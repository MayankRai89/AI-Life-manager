import apiClient from "./client";

export const goalsApi = {
  list: async (params = {}) => (await apiClient.get("/goals", { params })).data,
  create: async (payload) => (await apiClient.post("/goals", payload)).data,
  update: async (id, payload) => (await apiClient.put(`/goals/${id}`, payload)).data,
  updateProgress: async (id, progress) =>
    (await apiClient.patch(`/goals/${id}/progress`, { progress })).data,
  remove: async (id) => (await apiClient.delete(`/goals/${id}`)).data,
};

export default goalsApi;
