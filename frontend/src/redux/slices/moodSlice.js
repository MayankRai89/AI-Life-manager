import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import moodApi from "../../api/moodApi";

export const fetchTodayMood = createAsyncThunk(
  "mood/fetchTodayMood",
  async (_, { rejectWithValue }) => {
    try {
      const data = await moodApi.getLatestMood();
      return data.data?.moodCheckIn ?? null;
    } catch (err) {
      return rejectWithValue(
        err.response?.data?.message || err.message || "Failed to load latest mood"
      );
    }
  }
);

export const submitMoodCheckin = createAsyncThunk(
  "mood/submitMoodCheckin",
  async (moodPayload, { rejectWithValue }) => {
    try {
      const data = await moodApi.createMoodCheckIn(moodPayload);
      return data.data?.moodCheckIn || data.moodCheckIn || data;
    } catch (err) {
      return rejectWithValue(
        err.response?.data?.message || err.message || "Failed to save mood check-in"
      );
    }
  }
);

export const fetchMoodAnalytics = createAsyncThunk(
  "mood/fetchMoodAnalytics",
  async (days = 30, { rejectWithValue }) => {
    try {
      const data = await moodApi.getMoodAnalytics(days);
      return data.data || data;
    } catch (err) {
      return rejectWithValue(
        err.response?.data?.message || err.message || "Failed to load mood analytics"
      );
    }
  }
);

export const fetchMoodInsights = createAsyncThunk(
  "mood/fetchMoodInsights",
  async (days = 7, { rejectWithValue }) => {
    try {
      const data = await moodApi.getMoodInsights(days);
      return data.data || data;
    } catch (err) {
      return rejectWithValue(
        err.response?.data?.message || err.message || "Failed to load insights"
      );
    }
  }
);

const moodSlice = createSlice({
  name: "mood",
  initialState: {
    currentMood: null,
    selectedMoodPreset: "calm",
    energyLevel: 7,
    stressLevel: 3,
    note: "",
    analytics: null,
    insights: {
      daily: [],
      completionByCapacity: [],
      completionByMood: [],
    },
    loading: false,
    loadingInsights: false,
    submitting: false,
    error: null,
    insightsError: null,
    justSubmitted: false,
  },
  reducers: {
    setSelectedMoodPreset: (state, action) => {
      state.selectedMoodPreset = action.payload;
    },
    setEnergyLevel: (state, action) => {
      state.energyLevel = action.payload;
    },
    setStressLevel: (state, action) => {
      state.stressLevel = action.payload;
    },
    setMoodNote: (state, action) => {
      state.note = action.payload;
    },
    resetJustSubmitted: (state) => {
      state.justSubmitted = false;
    },
    resetMoodState: (state) => {
      state.currentMood = null;
      state.analytics = null;
      state.insights = {
        daily: [],
        completionByCapacity: [],
        completionByMood: [],
      };
      state.error = null;
      state.insightsError = null;
      state.justSubmitted = false;
    },
    clearMoodError: (state) => {
      state.error = null;
    },
  },
  extraReducers: (builder) => {
    builder
      // Fetch latest mood
      .addCase(fetchTodayMood.pending, (state) => {
        state.loading = true;
      })
      .addCase(fetchTodayMood.fulfilled, (state, action) => {
        state.loading = false;
        state.currentMood = action.payload || null;
        if (action.payload?.mood) {
          state.selectedMoodPreset = action.payload.mood;
          state.energyLevel = action.payload.energyLevel ?? state.energyLevel;
          state.stressLevel = action.payload.stressLevel ?? state.stressLevel;
        }
      })
      .addCase(fetchTodayMood.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload || null;
      })
      // Submit mood check-in
      .addCase(submitMoodCheckin.pending, (state) => {
        state.submitting = true;
        state.error = null;
      })
      .addCase(submitMoodCheckin.fulfilled, (state, action) => {
        state.submitting = false;
        state.currentMood = action.payload;
        if (action.payload?.mood) {
          state.selectedMoodPreset = action.payload.mood;
        }
        state.justSubmitted = true;
      })
      .addCase(submitMoodCheckin.rejected, (state, action) => {
        state.submitting = false;
        state.error = action.payload || "Failed to save mood check-in";
      })
      // Analytics
      .addCase(fetchMoodAnalytics.fulfilled, (state, action) => {
        state.analytics = action.payload;
      })
      // Insights
      .addCase(fetchMoodInsights.pending, (state) => {
        state.loadingInsights = true;
        state.insightsError = null;
      })
      .addCase(fetchMoodInsights.fulfilled, (state, action) => {
        state.loadingInsights = false;
        state.insights = action.payload || {
          daily: [],
          completionByCapacity: [],
          completionByMood: [],
        };
      })
      .addCase(fetchMoodInsights.rejected, (state, action) => {
        state.loadingInsights = false;
        state.insightsError = action.payload || "Failed to load insights";
      });
  },
});

export const {
  setSelectedMoodPreset,
  setEnergyLevel,
  setStressLevel,
  setMoodNote,
  resetJustSubmitted,
  resetMoodState,
  clearMoodError,
} = moodSlice.actions;

export default moodSlice.reducer;
