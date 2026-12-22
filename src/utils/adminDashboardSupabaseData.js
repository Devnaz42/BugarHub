import { apiRequest } from "../lib/apiClient";

export async function fetchAdminDashboardData() {
  const data = await apiRequest("/admin/dashboard");
  return {
    ...data,
    dailyRevenue: (data?.dailyRevenue || []).map((item) => ({
      ...item,
      date: new Date(item.date),
      total: Number(item.total || 0),
    })),
  };
}
