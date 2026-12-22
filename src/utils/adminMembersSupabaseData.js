import { apiRequest } from "../lib/apiClient";

export async function fetchAdminMembers() {
  const data = await apiRequest("/admin/members");
  return data?.members || [];
}

export async function updateAdminMemberStatus(memberId, status) {
  if (!memberId) throw new Error("ID Member tidak ditemukan.");
  if (!["active", "inactive", "suspended"].includes(status)) {
    throw new Error("Status akun Member tidak valid.");
  }

  await apiRequest(`/admin/members/${encodeURIComponent(memberId)}/status`, {
    method: "PATCH",
    body: { status },
  });

  return true;
}
