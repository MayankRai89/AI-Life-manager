import axios from "axios";

const normalizeApiBaseUrl = (rawUrl) => {
  if (!rawUrl || !rawUrl.trim()) {
    return "/api";
  }
  const trimmed = rawUrl.trim().replace(/\/+$/, "");
  if (trimmed === "/api" || trimmed.endsWith("/api")) {
    return trimmed;
  }
  return `${trimmed}/api`;
};

const BASE_URL = normalizeApiBaseUrl(import.meta.env.VITE_API_URL);

const apiClient = axios.create({
  baseURL: BASE_URL,
  timeout: 60000,
  withCredentials: true,
  headers: {
    "Content-Type": "application/json",
  },
});

let slowRequestsCount = 0;
const activeRequestTimers = new Map();

function emitColdStartStatus(show) {
  if (typeof window !== "undefined") {
    window.dispatchEvent(
      new CustomEvent("app-cold-start-status", { detail: { show } })
    );
  }
}

const clearSlowTimer = (config) => {
  if (!config) return;
  const timer = activeRequestTimers.get(config);
  if (timer) {
    clearTimeout(timer);
    activeRequestTimers.delete(config);
  }
  if (config.__wasSlow) {
    slowRequestsCount = Math.max(0, slowRequestsCount - 1);
    if (slowRequestsCount === 0) {
      emitColdStartStatus(false);
    }
  }
};

// Refresh-token coordination queue so concurrent 401s trigger only ONE refresh call
let isRefreshing = false;
let refreshWaitQueue = [];

const resolveRefreshQueue = (error, newToken = null) => {
  refreshWaitQueue.forEach((p) => {
    if (error) p.reject(error);
    else p.resolve(newToken);
  });
  refreshWaitQueue = [];
};

const emitAuthExpired = () => {
  localStorage.removeItem("ai_life_token");
  localStorage.removeItem("ai_life_user");
  if (typeof window !== "undefined") {
    window.dispatchEvent(new CustomEvent("app-auth-expired"));
  }
};

apiClient.interceptors.request.use(
  (config) => {
    const token = localStorage.getItem("ai_life_token");
    if (token) {
      config.headers.Authorization = `Bearer ${token}`;
    }

    const timer = setTimeout(() => {
      config.__wasSlow = true;
      slowRequestsCount++;
      emitColdStartStatus(true);
    }, 4000);
    activeRequestTimers.set(config, timer);

    return config;
  },
  (error) => Promise.reject(error)
);

apiClient.interceptors.response.use(
  (response) => {
    clearSlowTimer(response.config);
    return response;
  },
  async (error) => {
    const originalRequest = error.config;
    clearSlowTimer(originalRequest);

    const status = error.response?.status;
    const url = originalRequest?.url || "";
    const isAuthBypass =
      url.includes("/auth/login") ||
      url.includes("/auth/register") ||
      url.includes("/auth/refresh") ||
      url.includes("/auth/logout");

    if (status === 401 && originalRequest && !originalRequest._retry && !isAuthBypass) {
      if (isRefreshing) {
        return new Promise((resolve, reject) => {
          refreshWaitQueue.push({ resolve, reject });
        }).then((newToken) => {
          if (newToken) {
            originalRequest.headers.Authorization = `Bearer ${newToken}`;
          }
          return apiClient(originalRequest);
        });
      }

      originalRequest._retry = true;
      isRefreshing = true;

      try {
        const refreshRes = await axios.post(
          `${BASE_URL}/auth/refresh`,
          {},
          { withCredentials: true }
        );
        const newToken = refreshRes.data?.token;
        if (newToken) {
          localStorage.setItem("ai_life_token", newToken);
          originalRequest.headers.Authorization = `Bearer ${newToken}`;
        }
        resolveRefreshQueue(null, newToken);
        return apiClient(originalRequest);
      } catch (refreshErr) {
        resolveRefreshQueue(refreshErr, null);
        emitAuthExpired();
        return Promise.reject(refreshErr);
      } finally {
        isRefreshing = false;
      }
    }

    return Promise.reject(error);
  }
);

export default apiClient;
