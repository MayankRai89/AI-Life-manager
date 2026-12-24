import apiClient from "./client";

export const notificationsApi = {
  list: async (params = {}) => (await apiClient.get("/notifications", { params })).data,
  evaluate: async () => (await apiClient.post("/notifications/evaluate")).data,
  markRead: async (id) => (await apiClient.patch(`/notifications/${id}/read`)).data,
  dismiss: async (id) => (await apiClient.patch(`/notifications/${id}/dismiss`)).data,
};

export default notificationsApi;
