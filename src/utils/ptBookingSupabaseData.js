import { apiRequest } from "../lib/apiClient";

export async function fetchActiveTrainers() {
  const data = await apiRequest("/member/trainers");
  return data?.trainers || [];
}

export async function fetchTrainerBookedSlots(trainerId, bookingDate) {
  if (!trainerId || !bookingDate) {
    throw new Error("Trainer dan tanggal booking wajib dipilih.");
  }

  const data = await apiRequest(
    `/member/trainers/${encodeURIComponent(trainerId)}/booked-slots?date=${encodeURIComponent(bookingDate)}`
  );

  return data?.booked_slots || [];
}

function timeToMinutes(value) {
  const [hours, minutes] = String(value || "0:0").split(":").map(Number);
  return hours * 60 + minutes;
}

function minutesToTime(value) {
  return `${String(Math.floor(value / 60)).padStart(2, "0")}:${String(value % 60).padStart(2, "0")}`;
}

export function buildAvailablePTSlots(trainerId, bookingDate, bookedSlots) {
  const now = new Date();
  const slots = [];

  for (let hour = 8; hour < 22; hour += 1) {
    const startTime = minutesToTime(hour * 60);
    const endTime = minutesToTime((hour + 1) * 60);

    const slotStart = timeToMinutes(startTime);
    const slotEnd = timeToMinutes(endTime);

    const isPast = new Date(`${bookingDate}T${startTime}:00`).getTime() <= now.getTime();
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

export async function fetchAvailablePTSlots(trainerId, bookingDate) {
  const bookedSlots = await fetchTrainerBookedSlots(trainerId, bookingDate);
  return buildAvailablePTSlots(trainerId, bookingDate, bookedSlots);
}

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

  const data = await apiRequest("/member/pt-bookings", {
    method: "POST",
    body: {
      trainer_id: trainerId,
      booking_date: slot.date,
      start_time: slot.startTime,
      end_time: slot.endTime,
      activity,
      location,
      note,
    },
  });

  return data?.booking;
}
