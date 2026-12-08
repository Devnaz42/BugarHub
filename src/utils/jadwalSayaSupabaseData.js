
import { supabase } from "../lib/supabaseClient";

function formatDatabaseTime(value) {
  return String(value || "").slice(0, 5);
}

// Mengambil booking PT milik Member yang sedang login.
export async function fetchMemberPTBookings() {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError) {
    throw new Error(
      `Gagal memeriksa sesi login: ${authError.message}`
    );
  }

  if (!user) {
    throw new Error(
      "Sesi login tidak ditemukan. Silakan login kembali."
    );
  }

  const [bookingsResult, trainersResult] = await Promise.all([
    supabase
      .from("pt_bookings")
      .select(
        "id, trainer_id, booking_date, start_time, end_time, activity, location, status, cancellation_reason, pt_credit_charged, refund_processed, created_at"
      )
      .eq("member_id", user.id)
      .order("booking_date", { ascending: true })
      .order("start_time", { ascending: true }),

    supabase
      .from("trainer_directory")
      .select("user_id, full_name"),
  ]);

  if (bookingsResult.error) {
    throw new Error(
      `Gagal mengambil booking PT: ${bookingsResult.error.message}`
    );
  }

  if (trainersResult.error) {
    throw new Error(
      `Gagal mengambil nama Trainer: ${trainersResult.error.message}`
    );
  }

  const trainerNames = new Map(
    (trainersResult.data || []).map((trainer) => [
      trainer.user_id,
      trainer.full_name,
    ])
  );

  return (bookingsResult.data || []).map((booking) => ({
    id: booking.id,
    trainerId: booking.trainer_id,
    trainerName:
      trainerNames.get(booking.trainer_id) || "PT/Coach",
    type: booking.activity || "Personal Training",
    room: booking.location || "Area Gym BugarHub",
    date: booking.booking_date,
    startTime: formatDatabaseTime(booking.start_time),
    endTime: formatDatabaseTime(booking.end_time),
    status: booking.status,
    cancellationReason: booking.cancellation_reason || "",
    ptCreditCharged: Boolean(booking.pt_credit_charged),
    ptCreditRefunded: Boolean(booking.refund_processed),
    refundProcessed: Boolean(booking.refund_processed),
    createdAt: booking.created_at,
  }));
}

// Mengajukan pembatalan booking melalui RPC Supabase.
export async function requestSupabasePTBookingCancellation({
  bookingId,
  reason,
}) {
  if (!bookingId) {
    throw new Error(
      "Booking yang akan dibatalkan tidak ditemukan."
    );
  }

  const normalizedReason = String(reason || "").trim();

  if (normalizedReason.length < 3) {
    throw new Error(
      "Alasan pembatalan minimal 3 karakter."
    );
  }

  const { error } = await supabase.rpc(
    "request_pt_booking_cancellation",
    {
      p_booking_id: bookingId,
      p_reason: normalizedReason,
    }
  );

  if (error) {
    throw new Error(
      `Gagal mengajukan pembatalan: ${error.message}`
    );
  }

  return true;
}
