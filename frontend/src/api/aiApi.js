import apiClient from "./client";

export const aiApi = {
  getDailySuggestion: async (forceRefresh = false, options = {}) => {
    const response = await apiClient.get("/ai/daily-suggestion", {
      params: {
        ...(forceRefresh ? { forceRefresh: true } : {}),
        ...(options.async ? { async: true } : {}),
      },
      signal: options.signal,
    });
    return response.data;
  },

  decideDayPlan: async (id, { action, reason, edits }) => {
    const response = await apiClient.post(`/ai/daily-suggestion/${id}/decision`, {
      action,
      reason,
      edits,
    });
    return response.data;
  },

  getMoodAnalysis: async (days = 30) => {
    const response = await apiClient.get("/ai/mood-analysis", { params: { days } });
    return response.data;
  },

  getPrioritizeTasks: async () => {
    const response = await apiClient.get("/ai/prioritize-tasks");
    return response.data;
  },

  sendChat: async (message, conversationId = null) => {
    const payload = conversationId ? { message, conversationId } : { message };
    const response = await apiClient.post("/ai/chat", payload);
    return response.data;
  },

  listConversations: async () => {
    const response = await apiClient.get("/ai/conversations");
    return response.data;
  },

  createConversation: async (title) => {
    const response = await apiClient.post("/ai/conversations", title ? { title } : {});
    return response.data;
  },

  getConversation: async (id) => {
    const response = await apiClient.get(`/ai/conversations/${id}`);
    return response.data;
  },

  deleteConversation: async (id) => {
    const response = await apiClient.delete(`/ai/conversations/${id}`);
    return response.data;
  },

  submitPlanFeedback: async (id, { rating, reason }) => {
    const response = await apiClient.patch(`/ai/daily-suggestion/${id}/feedback`, {
      rating,
      reason,
    });
    return response.data;
  },

  getNudge: async (minutesSinceLastBreak = 0) => {
    const response = await apiClient.get("/ai/nudge", {
      params: { minutesSinceLastBreak },
    });
    return response.data;
  },

  getJobStatus: async (jobId) => {
    const response = await apiClient.get(`/jobs/${jobId}`);
    return response.data;
  },
};

export default aiApi;
