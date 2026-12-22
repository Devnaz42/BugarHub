import { apiRequest, getStoredAuthUser } from "../lib/apiClient";

function getCurrentRole() {
  return getStoredAuthUser()?.role || "";
}

export async function fetchPublishedClasses({ fromDate } = {}) {
  const query = fromDate ? `?from_date=${encodeURIComponent(fromDate)}` : "";
  const data = await apiRequest(`/member/classes${query}`);
  return data?.classes || [];
}

export async function fetchStaffClasses({ trainerOnly = false } = {}) {
  const role = getCurrentRole();
  const path = trainerOnly || role === "trainer" ? "/trainer/classes" : "/admin/classes";
  const data = await apiRequest(path);
  return data?.classes || [];
}

export async function fetchAdminPTSchedule() {
  const data = await apiRequest("/admin/pt-schedule");
  return data?.schedule || [];
}

export async function fetchActiveClassTrainers() {
  const data = await apiRequest("/admin/trainers");
  return (data?.trainers || [])
    .filter((trainer) => trainer.status === "Aktif")
    .map((trainer) => ({
      id: trainer.id,
      name: trainer.name,
      permittedClassTypes: trainer.permittedClassTypes || [],
      specializations: trainer.specialties || [],
    }));
}

export async function fetchCurrentTrainerClassPermissions() {
  const data = await apiRequest("/trainer/permissions");
  return {
    trainerId: data.trainerId,
    permittedClassTypes: data.permittedClassTypes || [],
    specializations: data.specializations || [],
  };
}

export async function createClassRecord(input) {
  const role = getCurrentRole();
  const path = role === "admin" ? "/admin/classes" : "/trainer/classes";

  const data = await apiRequest(path, {
    method: "POST",
    body: {
      title: String(input?.title || "").trim(),
      classType: String(input?.classType || input?.category || "").trim(),
      description: String(input?.description || "").trim() || null,
      ...(role === "admin" && input?.trainerId ? { trainerId: input.trainerId } : {}),
      date: input?.date,
      startTime: input?.startTime,
      endTime: input?.endTime,
      room: String(input?.room || "").trim() || null,
      capacity: Number(input?.capacity),
    },
  });

  return data?.class;
}

export async function updateClassRecord(classId, input) {
  if (!classId) {
    throw new Error("ID kelas tidak ditemukan.");
  }

  const role = getCurrentRole();
  const path =
    role === "admin"
      ? `/admin/classes/${encodeURIComponent(classId)}`
      : `/trainer/classes/${encodeURIComponent(classId)}`;

  const payload = {};
  if (input.title !== undefined) payload.title = String(input.title).trim();
  if (input.classType !== undefined || input.category !== undefined) {
    payload.classType = input.classType || input.category;
  }
  if (input.description !== undefined) payload.description = String(input.description || "").trim() || null;
  if (input.trainerId !== undefined && role === "admin") payload.trainerId = input.trainerId;
  if (input.date !== undefined) payload.date = input.date;
  if (input.startTime !== undefined) payload.startTime = input.startTime;
  if (input.endTime !== undefined) payload.endTime = input.endTime;
  if (input.room !== undefined) payload.room = input.room || null;
  if (input.capacity !== undefined) payload.capacity = Number(input.capacity);

  const data = await apiRequest(path, {
    method: "PATCH",
    body: payload,
  });

  return data?.class;
}

export async function setAdminClassStatus(classId, status) {
  const allowedStatuses = ["draft", "published", "cancelled", "completed"];
  if (!allowedStatuses.includes(status)) {
    throw new Error("Status kelas tidak valid.");
  }

  await apiRequest(`/admin/classes/${encodeURIComponent(classId)}/status`, {
    method: "PATCH",
    body: { status },
  });

  return true;
}

export async function bookClass(classId) {
  if (!classId) {
    throw new Error("Kelas yang dipilih tidak ditemukan.");
  }

  const data = await apiRequest(`/member/classes/${encodeURIComponent(classId)}/book`, {
    method: "POST",
  });

  return data?.reservation?.id || data?.reservation;
}

export async function cancelClassReservation(reservationId) {
  if (!reservationId) {
    throw new Error("Reservasi yang akan dibatalkan tidak ditemukan.");
  }

  await apiRequest(`/member/class-reservations/${encodeURIComponent(reservationId)}`, {
    method: "DELETE",
  });

  return true;
}

export async function fetchMemberClassReservations() {
  const data = await apiRequest("/member/class-reservations");
  return data?.reservations || [];
}

export async function fetchClassReservationsForClass(classId) {
  if (!classId) {
    throw new Error("ID kelas tidak ditemukan.");
  }

  const role = getCurrentRole();
  const base = role === "admin" ? "/admin/classes" : "/trainer/classes";
  const data = await apiRequest(`${base}/${encodeURIComponent(classId)}/participants`);
  return data?.participants || [];
}

export async function fetchCurrentTrainerClassParticipants() {
  const data = await apiRequest("/trainer/class-participants");
  return data?.participants || [];
}
