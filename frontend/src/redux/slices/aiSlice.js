import { createSlice, createAsyncThunk } from "@reduxjs/toolkit";
import aiApi from "../../api/aiApi";
import { updateTaskScoresFromAI } from "./taskSlice";

const INITIAL_CHAT_MESSAGE = {
  sender: "ai",
  text: "Hello! I'm your AI Life Assistant. How can I support your schedule or headspace right now?",
  timestamp: new Date().toISOString(),
};

export const fetchAIDayPlan = createAsyncThunk(
  "ai/fetchAIDayPlan",
  async (forceRefresh = false, { rejectWithValue }) => {
    try {
      const data = await aiApi.getDailySuggestion(forceRefresh);
      return data.data || data;
    } catch (err) {
      return rejectWithValue(
        err.response?.data?.message ||
          err.message ||
          "Unable to generate daily suggestion."
      );
    }
  }
);

export const fetchAIPrioritizedTasks = createAsyncThunk(
  "ai/fetchAIPrioritizedTasks",
  async (_, { dispatch, rejectWithValue }) => {
    try {
      const data = await aiApi.getPrioritizeTasks();
      const payload = data.data || data;
      const scoredTasks =
        payload?.tasks || payload?.prioritization?.tasks || [];
      if (Array.isArray(scoredTasks) && scoredTasks.length > 0) {
        dispatch(updateTaskScoresFromAI(scoredTasks));
      }
      return payload;
    } catch (err) {
      return rejectWithValue(
        err.response?.data?.message ||
          err.message ||
          "Unable to prioritize tasks."
      );
    }
  }
);

export const sendAIChatMessage = createAsyncThunk(
  "ai/sendAIChatMessage",
  async (message, { rejectWithValue }) => {
    try {
      const data = await aiApi.sendChat(message);
      return {
        userMessage: message,
        aiReply:
          data.data?.reply ||
          data.reply ||
          "I'm here to support your focus and wellbeing.",
        meta: data.data?.meta,
      };
    } catch (err) {
      return rejectWithValue({
        userMessage: message,
        error:
          err.response?.data?.message ||
          err.message ||
          "Unable to reach the AI assistant right now.",
      });
    }
  }
);

export const submitPlanFeedback = createAsyncThunk(
  "ai/submitPlanFeedback",
  async ({ planId, rating, reason }, { rejectWithValue }) => {
    try {
      const data = await aiApi.submitPlanFeedback(planId, { rating, reason });
      return data.data || data;
    } catch (err) {
      return rejectWithValue(
        err.response?.data?.message || err.message || "Failed to submit feedback"
      );
    }
  }
);

export const fetchAINudge = createAsyncThunk(
  "ai/fetchAINudge",
  async (minutesSinceLastBreak = 0, { rejectWithValue }) => {
    try {
      const data = await aiApi.getNudge(minutesSinceLastBreak);
      return data.data || data;
    } catch (err) {
      return rejectWithValue(
        err.response?.data?.message || err.message || "Could not retrieve nudge"
      );
    }
  }
);

const aiSlice = createSlice({
  name: "ai",
  initialState: {
    dayPlan: null,
    taskScores: [],
    latestNudge: null,
    isNudgeDismissed: false,
    chatMessages: [INITIAL_CHAT_MESSAGE],
    loadingPlan: false,
    loadingScores: false,
    loadingNudge: false,
    loadingChat: false,
    error: null,
    planError: null,
    scoresError: null,
    nudgeError: null,
  },
  reducers: {
    dismissNudge: (state) => {
      state.isNudgeDismissed = true;
    },
    restoreNudge: (state) => {
      state.isNudgeDismissed = false;
    },
    setNudge: (state, action) => {
      state.latestNudge = action.payload;
      state.isNudgeDismissed = false;
    },
    resetAIState: (state) => {
      state.dayPlan = null;
      state.taskScores = [];
      state.latestNudge = null;
      state.isNudgeDismissed = false;
      state.chatMessages = [INITIAL_CHAT_MESSAGE];
      state.error = null;
      state.planError = null;
      state.scoresError = null;
      state.nudgeError = null;
    },
    clearAIError: (state) => {
      state.error = null;
      state.planError = null;
      state.scoresError = null;
      state.nudgeError = null;
    },
  },
  extraReducers: (builder) => {
    builder
      // Day Plan
      .addCase(fetchAIDayPlan.pending, (state) => {
        state.loadingPlan = true;
        state.error = null;
        state.planError = null;
      })
      .addCase(fetchAIDayPlan.fulfilled, (state, action) => {
        state.loadingPlan = false;
        state.planError = null;
        if (action.payload) {
          const prev = state.dayPlan || {};
          state.dayPlan = {
            ...prev,
            ...(typeof action.payload === "object" ? action.payload : {}),
            summary:
              action.payload.summary ||
              action.payload.suggestion ||
              prev.summary ||
              "",
            _id: action.payload._id || action.payload.plan?._id || prev._id,
            plan: action.payload.plan || prev.plan || null,
            feedback:
              action.payload.feedback ||
              action.payload.plan?.feedback ||
              null,
            orderedTaskIds:
              action.payload.orderedTaskIds || prev.orderedTaskIds || [],
            focusTasks:
              action.payload.focusTasks ||
              action.payload.plan?.focusTasks ||
              [],
            wellnessActivities:
              action.payload.wellnessActivities ||
              action.payload.plan?.wellnessActivities ||
              [],
            notes: action.payload.notes || action.payload.plan?.notes || "",
            meta: action.payload.meta || prev.meta || null,
          };
        }
      })
      .addCase(fetchAIDayPlan.rejected, (state, action) => {
        state.loadingPlan = false;
        state.planError =
          action.payload || "Unable to generate daily suggestion. Please try again.";
      })
      // Submit Plan Feedback
      .addCase(submitPlanFeedback.fulfilled, (state, action) => {
        const fb = action.payload?.feedback || action.payload?.plan?.feedback;
        if (fb && state.dayPlan) {
          state.dayPlan.feedback = fb;
          if (state.dayPlan.plan) {
            state.dayPlan.plan.feedback = fb;
          }
        }
      })
      // Prioritize Tasks
      .addCase(fetchAIPrioritizedTasks.pending, (state) => {
        state.loadingScores = true;
        state.scoresError = null;
      })
      .addCase(fetchAIPrioritizedTasks.fulfilled, (state, action) => {
        state.loadingScores = false;
        state.scoresError = null;
        if (action.payload) {
          state.taskScores = action.payload;
        }
      })
      .addCase(fetchAIPrioritizedTasks.rejected, (state, action) => {
        state.loadingScores = false;
        state.scoresError =
          action.payload || "Unable to prioritize tasks. Please try again.";
      })
      // Chat
      .addCase(sendAIChatMessage.pending, (state) => {
        state.loadingChat = true;
      })
      .addCase(sendAIChatMessage.fulfilled, (state, action) => {
        state.loadingChat = false;
        state.chatMessages.push({
          sender: "user",
          text: action.payload.userMessage,
          timestamp: new Date().toISOString(),
        });
        state.chatMessages.push({
          sender: "ai",
          text: action.payload.aiReply,
          timestamp: new Date().toISOString(),
        });
      })
      .addCase(sendAIChatMessage.rejected, (state, action) => {
        state.loadingChat = false;
        const userMessage = action.payload?.userMessage;
        const errMsg =
          action.payload?.error ||
          "Sorry, I couldn't respond right now. Please try again in a moment.";
        if (userMessage) {
          state.chatMessages.push({
            sender: "user",
            text: userMessage,
            timestamp: new Date().toISOString(),
          });
        }
        state.chatMessages.push({
          sender: "ai",
          text: errMsg,
          isError: true,
          timestamp: new Date().toISOString(),
        });
      })
      // Nudges
      .addCase(fetchAINudge.pending, (state) => {
        state.loadingNudge = true;
        state.nudgeError = null;
      })
      .addCase(fetchAINudge.fulfilled, (state, action) => {
        state.loadingNudge = false;
        state.nudgeError = null;
        if (action.payload) {
          state.latestNudge = action.payload;
          state.isNudgeDismissed = false;
        }
      })
      .addCase(fetchAINudge.rejected, (state, action) => {
        state.loadingNudge = false;
        state.nudgeError =
          action.payload || "Could not retrieve wellness nudge.";
      });
  },
});

export const {
  dismissNudge,
  restoreNudge,
  setNudge,
  resetAIState,
  clearAIError,
} = aiSlice.actions;
export default aiSlice.reducer;
