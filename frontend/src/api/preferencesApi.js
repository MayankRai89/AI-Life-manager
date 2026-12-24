import apiClient from "./client";

export const preferencesApi = {
  get: async () => (await apiClient.get("/preferences")).data,
  update: async (payload) => (await apiClient.put("/preferences", payload)).data,
};

export default preferencesApi;
