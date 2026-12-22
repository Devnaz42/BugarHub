
import { supabase } from "../lib/supabaseClient";

const CLASS_COLUMNS = [
  "id",
  "title",
  "class_type",
  "description",
  "trainer_id",
  "class_date",
  "start_time",
  "end_time",
  "location",
  "capacity",
  "enrolled_count",
  "status",
  "created_by",
  "created_at",
  "updated_at",
].join(",");

const RESERVATION_COLUMNS = [
  "id",
  "class_id",
  "member_id",
  "trainer_id",
  "status",
  "joined_at",
  "cancelled_at",
].join(",");

function formatDatabaseTime(value) {
  return String(value || "").slice(0, 5);
}

function normalizeClass(row, trainerNames = new Map()) {
  return {
    id: row.id,
    title: row.title,
    category: row.class_type,
    classType: row.class_type,
    description: row.description || "",
    trainerId: row.trainer_id,
    trainerName: trainerNames.get(row.trainer_id) || "PT/Coach",
    date: row.class_date,
    dateISO: row.class_date,
    startTime: formatDatabaseTime(row.start_time),
    endTime: formatDatabaseTime(row.end_time),
    room: row.location || "Gym BugarHub",
    capacity: Number(row.capacity),
    students: Number(row.enrolled_count),
    enrolledCount: Number(row.enrolled_count),
    status: row.status,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

async function requireCurrentUser() {
  const { data, error } = await supabase.auth.getUser();

  if (error) {
    throw new Error(`Gagal memeriksa sesi login: ${error.message}`);
  }

  if (!data.user) {
    throw new Error("Sesi login tidak ditemukan. Silakan login kembali.");
  }

  return data.user;
}

async function getTrainerNameMap(classes) {
  const trainerIds = [
    ...new Set(
      classes
        .map((item) => item.trainer_id)
        .filter(Boolean)
    ),
  ];

  if (trainerIds.length === 0) {
    return new Map();
  }

  const { data, error } = await supabase.rpc("get_trainer_names", {
    p_trainer_ids: trainerIds,
  });

  if (error) {
    throw new Error(`Gagal mengambil nama Trainer: ${error.message}`);
  }

  return new Map(
    (data || []).map((trainer) => [
      trainer.user_id,
      trainer.full_name,
    ])
  );
}

async function mapClasses(rows) {
  const trainerNames = await getTrainerNameMap(rows || []);

  return (rows || []).map((row) =>
    normalizeClass(row, trainerNames)
  );
}

// Mengambil kelas yang telah dipublikasikan.
// fromDate dapat digunakan untuk membatasi tanggal kelas.
export async function fetchPublishedClasses({ fromDate } = {}) {
  let query = supabase
    .from("classes")
    .select(CLASS_COLUMNS)
    .eq("status", "published")
    .order("class_date", { ascending: true })
    .order("start_time", { ascending: true });

  if (fromDate) {
    query = query.gte("class_date", fromDate);
  }

  const { data, error } = await query;

  if (error) {
    throw new Error(`Gagal mengambil jadwal kelas: ${error.message}`);
  }

  return mapClasses(data);
}

// Mengambil kelas yang dapat dilihat oleh Staff.
// RLS database tetap menentukan kelas yang boleh diakses.
export async function fetchStaffClasses({ trainerOnly = false } = {}) {
  let query = supabase
    .from("classes")
    .select(CLASS_COLUMNS)
    .order("class_date", { ascending: true })
    .order("start_time", { ascending: true });

  if (trainerOnly) {
    const user = await requireCurrentUser();
    query = query.eq("trainer_id", user.id);
  }

  const { data, error } = await query;

  if (error) {
    throw new Error(`Gagal mengambil data kelas Staff: ${error.message}`);
  }

  return mapClasses(data);
}

// Mengambil sesi Personal Training untuk kalender Admin.
// RPC membatasi data ini hanya untuk akun Admin.
export async function fetchAdminPTSchedule() {
  const { data, error } = await supabase.rpc("get_admin_pt_schedule");

  if (error) {
    throw new Error(`Gagal mengambil jadwal Personal Training: ${error.message}`);
  }

  return (data || []).map((row) => ({
    id: `pt-${row.booking_id}`,
    sourceId: row.booking_id,
    eventType: "personal_training",
    title: row.activity || "Personal Training",
    category: "Personal Training",
    classType: "Personal Training",
    description: row.note || "",
    trainerId: row.trainer_id,
    trainerName: row.trainer_name || "Trainer",
    memberId: row.member_id,
    memberName: row.member_name || "Member BugarHub",
    memberEmail: row.member_email || "",
    date: row.booking_date,
    dateISO: row.booking_date,
    startTime: formatDatabaseTime(row.start_time),
    endTime: formatDatabaseTime(row.end_time),
    room: row.location || "Gym BugarHub",
    capacity: 1,
    students: 1,
    enrolledCount: 1,
    status: row.booking_status,
    cancellationReason: row.cancellation_reason || "",
    createdAt: row.created_at,
  }));
}

// Mengambil Trainer aktif untuk pilihan penugasan kelas Admin.
export async function fetchActiveClassTrainers() {
  const { data: trainerProfiles, error: trainerError } = await supabase
    .from("trainer_profiles")
    .select("user_id, permitted_class_types, specializations")
    .eq("status", "active");

  if (trainerError) {
    throw new Error(
      `Gagal mengambil daftar Trainer: ${trainerError.message}`
    );
  }

  const trainerIds = (trainerProfiles || []).map(
    (trainer) => trainer.user_id
  );

  if (trainerIds.length === 0) return [];

  const { data: profiles, error: profileError } = await supabase
    .from("profiles")
    .select("id, full_name")
    .in("id", trainerIds)
    .eq("role", "trainer")
    .eq("status", "active")
    .order("full_name", { ascending: true });

  if (profileError) {
    throw new Error(
      `Gagal mengambil profil Trainer: ${profileError.message}`
    );
  }

  const profileMap = new Map(
    (profiles || []).map((profile) => [
      profile.id,
      profile.full_name,
    ])
  );

  return (trainerProfiles || [])
    .filter((trainer) => profileMap.has(trainer.user_id))
    .map((trainer) => ({
      id: trainer.user_id,
      name: profileMap.get(trainer.user_id),
      permittedClassTypes: trainer.permitted_class_types || [],
      specializations: trainer.specializations || [],
    }));
}

// Mengambil kategori kelas yang diizinkan untuk Trainer yang sedang login.
export async function fetchCurrentTrainerClassPermissions() {
  const user = await requireCurrentUser();

  const { data, error } = await supabase
    .from("trainer_profiles")
    .select("user_id, permitted_class_types, specializations, status")
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    throw new Error(
      `Gagal mengambil izin kelas Trainer: ${error.message}`
    );
  }

  if (!data || data.status !== "active") {
    throw new Error("Profil Trainer tidak ditemukan atau tidak aktif.");
  }

  return {
    trainerId: data.user_id,
    permittedClassTypes: data.permitted_class_types || [],
    specializations: data.specializations || [],
  };
}

// Membuat kelas baru.
// Trainer akan mendapatkan status draft melalui database trigger.
export async function createClassRecord(input) {
  const user = await requireCurrentUser();

  const title = String(input?.title || "").trim();
  const classType = String(
    input?.classType || input?.category || ""
  ).trim();

  const trainerId = input?.trainerId || user.id;

  if (!title || !classType || !input?.date) {
    throw new Error("Judul, jenis kelas, dan tanggal wajib diisi.");
  }

  if (!input?.startTime || !input?.endTime) {
    throw new Error("Jam mulai dan jam selesai wajib diisi.");
  }

  if (input.startTime >= input.endTime) {
    throw new Error("Jam selesai harus lebih besar dari jam mulai.");
  }

  const capacity = Number(input.capacity);

  if (!Number.isInteger(capacity) || capacity < 1 || capacity > 100) {
    throw new Error("Kapasitas harus berupa angka antara 1 sampai 100.");
  }

  const payload = {
    title,
    class_type: classType,
    description: String(input.description || "").trim() || null,
    trainer_id: trainerId,
    class_date: input.date,
    start_time: input.startTime,
    end_time: input.endTime,
    location: String(input.room || "").trim() || null,
    capacity,
    created_by: user.id,
  };

  const { data, error } = await supabase
    .from("classes")
    .insert(payload)
    .select(CLASS_COLUMNS)
    .single();

  if (error) {
    throw new Error(`Gagal membuat kelas: ${error.message}`);
  }

  return (await mapClasses([data]))[0];
}

// Mengubah detail kelas tanpa mengubah enrolled_count.
export async function updateClassRecord(classId, input) {
  if (!classId) {
    throw new Error("ID kelas tidak ditemukan.");
  }

  const payload = {};

  if (input.title !== undefined) {
    payload.title = String(input.title).trim();
  }

  if (input.classType !== undefined || input.category !== undefined) {
    payload.class_type = input.classType || input.category;
  }

  if (input.description !== undefined) {
    payload.description = String(input.description).trim() || null;
  }

  if (input.trainerId !== undefined) {
    payload.trainer_id = input.trainerId;
  }

  if (input.date !== undefined) {
    payload.class_date = input.date;
  }

  if (input.startTime !== undefined) {
    payload.start_time = input.startTime;
  }

  if (input.endTime !== undefined) {
    payload.end_time = input.endTime;
  }

  if (input.room !== undefined) {
    payload.location = input.room || null;
  }

  if (input.capacity !== undefined) {
    payload.capacity = Number(input.capacity);
  }

  if (Object.keys(payload).length === 0) {
    throw new Error("Tidak ada perubahan data kelas.");
  }

  const { data, error } = await supabase
    .from("classes")
    .update(payload)
    .eq("id", classId)
    .select(CLASS_COLUMNS)
    .single();

  if (error) {
    throw new Error(`Gagal memperbarui kelas: ${error.message}`);
  }

  return (await mapClasses([data]))[0];
}

// Publikasi, pembatalan, atau penyelesaian kelas oleh Admin.
export async function setAdminClassStatus(classId, status) {
  const allowedStatuses = [
    "draft",
    "published",
    "cancelled",
    "completed",
  ];

  if (!allowedStatuses.includes(status)) {
    throw new Error("Status kelas tidak valid.");
  }

  const { error } = await supabase.rpc("admin_set_class_status", {
    p_class_id: classId,
    p_status: status,
  });

  if (error) {
    throw new Error(`Gagal mengubah status kelas: ${error.message}`);
  }

  return true;
}

// Member mendaftar kelas melalui RPC database.
export async function bookClass(classId) {
  if (!classId) {
    throw new Error("Kelas yang dipilih tidak ditemukan.");
  }

  const { data, error } = await supabase.rpc("book_class", {
    p_class_id: classId,
  });

  if (error) {
    throw new Error(`Gagal melakukan reservasi kelas: ${error.message}`);
  }

  return data;
}

// Member membatalkan reservasi melalui RPC database.
export async function cancelClassReservation(reservationId) {
  if (!reservationId) {
    throw new Error("Reservasi yang akan dibatalkan tidak ditemukan.");
  }

  const { error } = await supabase.rpc("cancel_class_reservation", {
    p_reservation_id: reservationId,
  });

  if (error) {
    throw new Error(`Gagal membatalkan reservasi: ${error.message}`);
  }

  return true;
}

// Mengambil reservasi Member yang sedang login.
// Data profil Member akan ditambahkan melalui RPC roster
// pada tahap integrasi Trainer.
export async function fetchMemberClassReservations() {
  const user = await requireCurrentUser();

  const { data, error } = await supabase
    .from("class_reservations")
    .select(RESERVATION_COLUMNS)
    .eq("member_id", user.id)
    .order("joined_at", { ascending: false });

  if (error) {
    throw new Error(`Gagal mengambil reservasi kelas: ${error.message}`);
  }

  return data || [];
}

// Mengambil reservasi sebuah kelas.
// RLS database membatasi baris yang boleh dilihat pengguna.
// Mengambil daftar peserta melalui RPC yang memiliki pemeriksaan akses.
export async function fetchClassReservationsForClass(classId) {
  if (!classId) {
    throw new Error("ID kelas tidak ditemukan.");
  }

  const { data, error } = await supabase.rpc(
    "get_class_reservation_roster",
    {
      p_class_id: classId,
    }
  );

  if (error) {
    throw new Error(
      `Gagal mengambil daftar peserta kelas: ${error.message}`
    );
  }

  return (data || []).map((item) => ({
    id: item.reservation_id,
    classId,
    memberId: item.member_id,
    memberName: item.member_name || "Member BugarHub",
    memberEmail: item.member_email || "",
    status: "joined",
    createdAt: item.joined_at,
    joinedAt: item.joined_at,
  }));
}

// Mengambil seluruh peserta kelas milik Trainer yang sedang login.
// Kelas diambil khusus milik Trainer, lalu daftar pesertanya diambil
// melalui RPC roster yang sudah memeriksa kepemilikan kelas.
export async function fetchCurrentTrainerClassParticipants() {
  const classes = await fetchStaffClasses({ trainerOnly: true });

  const groups = await Promise.all(
    classes.map(async (classItem) => {
      const rows = await fetchClassReservationsForClass(classItem.id);

      return rows.map((row) => ({
        ...row,
        reservationType: "trainer_class",
        // Roster hanya berisi Member yang masih bergabung.
        status: "confirmed",
        trainerId: classItem.trainerId,
        trainerName: classItem.trainerName,
        className: classItem.title || "Kelas BugarHub",
        category: classItem.category || "Fitness",
        date: classItem.dateISO || classItem.date,
        dateISO: classItem.dateISO || classItem.date,
        startTime: classItem.startTime,
        endTime: classItem.endTime,
        room: classItem.room,
        classStatus: classItem.status,
      }));
    })
  );

  return groups.flat();
}
