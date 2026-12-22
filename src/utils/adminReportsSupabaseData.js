import { apiRequest } from "../lib/apiClient";

export async function fetchAdminSalesReport() {
  return apiRequest("/admin/reports/sales");
}
