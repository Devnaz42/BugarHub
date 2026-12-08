
import { supabase } from "../lib/supabaseClient";

// Mengubah data Trainer dari Supabase menjadi format yang digunakan frontend.
function mapTrainer(row) {
  const specializations = Array.isArray(row.specializations)
    ? row.specializations
    : [];

  return {
    id: row.trainer_id,
    name: row.full_name,
    focus: specializations.length
      ? specializations.join(" · ")
      : "Personal Training",
    rating: row.rating == null ? null : Number(row.rating),
    experienceYears: Number(row.experience_years || 0),
    image: row.avatar_url || null,
    bio: row.bio || "Trainer BugarHub.",
    specializations,
    permittedClassTypes: Array.isArray(row.permitted_class_types)
      ? row.permitted_class_types
      : [],
  };
}

// Mengambil daftar Trainer aktif melalui RPC Supabase.
export async function fetchActiveTrainers() {
  const { data, error } = await supabase.rpc("get_active_trainers");

  if (error) {
    throw new Error(`Gagal mengambil daftar Trainer: ${error.message}`);
  }

  return (data || []).map(mapTrainer);
}

// Mengambil jam booking yang sudah terisi pada tanggal tertentu.
export async function fetchTrainerBookedSlots(trainerId, bookingDate) {
  if (!trainerId || !bookingDate) {
    throw new Error("Trainer dan tanggal booking wajib dipilih.");
  }

  const { data, error } = await supabase.rpc(
    "get_trainer_booked_slots",
    {
      p_trainer_id: trainerId,
      p_booking_date: bookingDate,
    }
  );

  if (error) {
    throw new Error(`Gagal mengambil jadwal Trainer: ${error.message}`);
  }

  return data || [];
}

function timeToMinutes(value) {
  const [hours, minutes] = String(value || "0:0")
    .split(":")
    .map(Number);

  return hours * 60 + minutes;
}

function minutesToTime(value) {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(
    value % 60
  ).padStart(2, "0")}`;
}

// Membuat slot satu jam yang tidak bertabrakan dengan booking database.
export function buildAvailablePTSlots(trainerId, bookingDate, bookedSlots) {
  const now = new Date();
  const slots = [];

  for (let hour = 8; hour < 22; hour += 1) {
    const startTime = minutesToTime(hour * 60);
    const endTime = minutesToTime((hour + 1) * 60);

    const slotStart = timeToMinutes(startTime);
    const slotEnd = timeToMinutes(endTime);

    const isPast = new Date(
      `${bookingDate}T${startTime}:00`
    ).getTime() <= now.getTime();

    if (isPast) continue;

    const hasConflict = bookedSlots.some((booking) => {
      const bookingStart = timeToMinutes(booking.start_time);
      const bookingEnd = timeToMinutes(booking.end_time);

      return slotStart < bookingEnd && slotEnd > bookingStart;
    });

    if (hasConflict) continue;

    slots.push({
      key: `${trainerId}-${bookingDate}-${startTime}`,
      trainerId,
      date: bookingDate,
      startTime,
      endTime,
      type: "Personal Training",
      room: "Area Gym BugarHub",
      note: "",
    });
  }

  return slots;
}

// Mengambil slot kosong untuk Trainer pada tanggal tertentu.
export async function fetchAvailablePTSlots(trainerId, bookingDate) {
  const bookedSlots = await fetchTrainerBookedSlots(
    trainerId,
    bookingDate
  );

  return buildAvailablePTSlots(
    trainerId,
    bookingDate,
    bookedSlots
  );
}

// Membuat booking melalui RPC.
// Pengurangan PT Credits dilakukan oleh database, bukan frontend.
export async function createSupabasePTBooking({
  trainerId,
  slot,
  activity = "Personal Training",
  location = "Area Gym BugarHub",
  note = null,
}) {
  if (!trainerId || !slot?.date || !slot?.startTime || !slot?.endTime) {
    throw new Error("Data booking belum lengkap.");
  }

  const { data, error } = await supabase.rpc("create_pt_booking", {
    p_trainer_id: trainerId,
    p_booking_date: slot.date,
    p_start_time: slot.startTime,
    p_end_time: slot.endTime,
    p_activity: activity,
    p_location: location,
    p_note: note,
  });

  if (error) {
    throw new Error(error.message);
  }

  return {
    id: data,
    trainerId,
    date: slot.date,
    startTime: slot.startTime,
    endTime: slot.endTime,
    status: "confirmed",
  };
}