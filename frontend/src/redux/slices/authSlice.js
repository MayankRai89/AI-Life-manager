import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import authApi from "../../api/authApi";

function loadStoredUser() {
  try {
    const raw = localStorage.getItem("ai_life_user");
    return raw ? JSON.parse(raw) : null;
  } catch {
    localStorage.removeItem("ai_life_user");
    return null;
  }
}

function loadStoredToken() {
  try {
    const raw = localStorage.getItem("ai_life_token");
    if (!raw || raw === "demo-token") {
      if (raw === "demo-token") {
        localStorage.removeItem("ai_life_token");
        localStorage.removeItem("ai_life_user");
      }
      return null;
    }
    return raw;
  } catch {
    return null;
  }
}

const storedToken = loadStoredToken();
const storedUser = storedToken ? loadStoredUser() : null;

const initialState = {
  user: storedUser,
  token: storedToken,
  isAuthenticated: Boolean(storedToken && storedUser),
  initializing: Boolean(storedToken),
  loading: false,
  error: null,
};

const extractUser = (payload) => payload?.data?.user || payload?.user || null;

export const loginUser = createAsyncThunk(
  "auth/login",
  async (credentials, { rejectWithValue }) => {
    try {
      const data = await authApi.login(credentials);
      const user = extractUser(data);
      if (data.token) {
        localStorage.setItem("ai_life_token", data.token);
      }
      if (user) {
        localStorage.setItem("ai_life_user", JSON.stringify(user));
      }
      return { token: data.token || null, user };
    } catch (err) {
      const msg = err.response?.data?.message || err.message || "Login failed";
      return rejectWithValue(msg);
    }
  }
);

export const registerUser = createAsyncThunk(
  "auth/register",
  async (userData, { rejectWithValue }) => {
    try {
      const data = await authApi.register(userData);
      const user = extractUser(data);
      if (data.token) {
        localStorage.setItem("ai_life_token", data.token);
      }
      if (user) {
        localStorage.setItem("ai_life_user", JSON.stringify(user));
      }
      return { token: data.token || null, user };
    } catch (err) {
      const validationErrors = err.response?.data?.errors;
      const msg =
        (Array.isArray(validationErrors) && validationErrors.length > 0
          ? validationErrors.map((e) => e.message).join(". ")
          : null) ||
        err.response?.data?.message ||
        err.message ||
        "Registration failed";
      return rejectWithValue(msg);
    }
  }
);

export const logoutUser = createAsyncThunk("auth/logoutUser", async () => {
  try {
    await authApi.logout();
  } catch {
    // Proceed with local logout even if network call fails
  }
  localStorage.removeItem("ai_life_token");
  localStorage.removeItem("ai_life_user");
  return true;
});

export const fetchCurrentUser = createAsyncThunk(
  "auth/fetchCurrentUser",
  async (_, { rejectWithValue }) => {
    try {
      const data = await authApi.getMe();
      const user = extractUser(data);
      if (user) {
        localStorage.setItem("ai_life_user", JSON.stringify(user));
      }
      return { user };
    } catch (err) {
      localStorage.removeItem("ai_life_token");
      localStorage.removeItem("ai_life_user");
      return rejectWithValue(err.response?.data?.message || "Session expired");
    }
  }
);

export const saveUserProfile = createAsyncThunk(
  "auth/saveUserProfile",
  async (profileData, { rejectWithValue }) => {
    try {
      const data = await authApi.updateProfile(profileData);
      const user = extractUser(data);
      if (user) {
        localStorage.setItem("ai_life_user", JSON.stringify(user));
      }
      return user;
    } catch (err) {
      const msg =
        err.response?.data?.message || err.message || "Failed to update profile";
      return rejectWithValue(msg);
    }
  }
);

const authSlice = createSlice({
  name: "auth",
  initialState,
  reducers: {
    logout: (state) => {
      state.user = null;
      state.token = null;
      state.isAuthenticated = false;
      state.initializing = false;
      state.error = null;
      localStorage.removeItem("ai_life_token");
      localStorage.removeItem("ai_life_user");
    },
    updateUserProfile: (state, action) => {
      if (!state.user) return;
      state.user = { ...state.user, ...action.payload };
      localStorage.setItem("ai_life_user", JSON.stringify(state.user));
    },
    clearAuthError: (state) => {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      // Login
      .addCase(loginUser.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(loginUser.fulfilled, (state, action) => {
        state.loading = false;
        state.user = action.payload.user;
        state.token = action.payload.token;
        state.isAuthenticated = Boolean(action.payload.user);
        state.initializing = false;
      })
      .addCase(loginUser.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })
      // Register
      .addCase(registerUser.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(registerUser.fulfilled, (state, action) => {
        state.loading = false;
        state.user = action.payload.user;
        state.token = action.payload.token;
        state.isAuthenticated = Boolean(action.payload.user);
        state.initializing = false;
      })
      .addCase(registerUser.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      })
      // Logout
      .addCase(logoutUser.fulfilled, (state) => {
        state.user = null;
        state.token = null;
        state.isAuthenticated = false;
        state.initializing = false;
        state.error = null;
      })
      // Get Me
      .addCase(fetchCurrentUser.pending, (state) => {
        state.initializing = true;
      })
      .addCase(fetchCurrentUser.fulfilled, (state, action) => {
        state.initializing = false;
        if (action.payload.user) {
          state.user = action.payload.user;
          state.isAuthenticated = true;
        } else {
          state.user = null;
          state.token = null;
          state.isAuthenticated = false;
        }
      })
      .addCase(fetchCurrentUser.rejected, (state) => {
        state.initializing = false;
        state.user = null;
        state.token = null;
        state.isAuthenticated = false;
      })
      // Save User Profile
      .addCase(saveUserProfile.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(saveUserProfile.fulfilled, (state, action) => {
        state.loading = false;
        if (action.payload) {
          state.user = { ...state.user, ...action.payload };
        }
      })
      .addCase(saveUserProfile.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload;
      });
  },
});

export const { logout, updateUserProfile, clearAuthError } = authSlice.actions;
export default authSlice.reducer;
