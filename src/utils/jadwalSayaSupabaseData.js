import { apiRequest } from "../lib/apiClient";

export async function fetchMemberPTBookings() {
  const data = await apiRequest("/member/pt-bookings");
  return data?.bookings || [];
}

export async function requestSupabasePTBookingCancellation({ bookingId, reason }) {
  if (!bookingId) {
    throw new Error("Booking yang akan dibatalkan tidak ditemukan.");
  }

  const normalizedReason = String(reason || "").trim();
  if (normalizedReason.length < 3) {
    throw new Error("Alasan pembatalan minimal 3 karakter.");
  }

  await apiRequest(`/member/pt-bookings/${encodeURIComponent(bookingId)}/cancel-request`, {
    method: "POST",
    body: { reason: normalizedReason },
  });

  return true;
}
