import apiClient from "./client";

export const privacyApi = {
  exportMyData: async () => {
    const response = await apiClient.get("/privacy/export", { responseType: "blob" });
    return response.data;
  },
  getConsent: async () => (await apiClient.get("/privacy/consent")).data,
  updateConsent: async (payload) => (await apiClient.put("/privacy/consent", payload)).data,
  getGrievanceInfo: async () => (await apiClient.get("/privacy/grievance")).data,
};

export default privacyApi;
