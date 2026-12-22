import { supabase } from "../lib/supabaseClient";

const formatTime = (value) => String(value || "").slice(0, 5);
const localDateISO = () => {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
};

export async function fetchAdminTrainers() {
  const [profilesResult, trainerProfilesResult, classesResult, bookingsResult] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email, phone, avatar_url, status, created_at").eq("role", "trainer").order("full_name"),
    supabase.from("trainer_profiles").select("user_id, bio, experience_years, specializations, permitted_class_types, rating, avatar_url, status"),
    supabase.from("classes").select("id, trainer_id, title, class_type, class_date, start_time, end_time, location, status").order("class_date").order("start_time"),
    supabase.rpc("get_admin_pt_schedule"),
  ]);
  for (const [label, result] of [["profil trainer", profilesResult], ["detail trainer", trainerProfilesResult], ["jadwal kelas", classesResult], ["jadwal PT", bookingsResult]]) {
    if (result.error) throw new Error(`Gagal mengambil ${label}: ${result.error.message}`);
  }

  const detailById = new Map((trainerProfilesResult.data || []).map((row) => [row.user_id, row]));
  const allEvents = [
    ...(classesResult.data || []).filter((row) => row.status !== "cancelled").map((row) => ({
      id: `class-${row.id}`, trainerId: row.trainer_id, title: row.title || row.class_type || "Kelas",
      type: "Kelas", date: row.class_date, startTime: formatTime(row.start_time), endTime: formatTime(row.end_time),
      location: row.location || "Gym BugarHub", status: row.status,
    })),
    ...(bookingsResult.data || []).filter((row) => row.booking_status !== "cancelled" && row.booking_status !== "rejected").map((row) => ({
      id: `pt-${row.booking_id}`, trainerId: row.trainer_id, title: row.activity || "Personal Training",
      type: "Personal Training", date: row.booking_date, startTime: formatTime(row.start_time), endTime: formatTime(row.end_time),
      location: row.location || "Gym BugarHub", status: row.booking_status,
    })),
  ];
  const today = localDateISO();
  const byTrainer = new Map();
  for (const event of allEvents) {
    if (!byTrainer.has(event.trainerId)) byTrainer.set(event.trainerId, []);
    byTrainer.get(event.trainerId).push(event);
  }

  return (profilesResult.data || []).map((profile) => {
    const detail = detailById.get(profile.id) || {};
    const events = (byTrainer.get(profile.id) || []).sort((a, b) => `${a.date}T${a.startTime}`.localeCompare(`${b.date}T${b.startTime}`));
    const upcoming = events.find((event) => event.date >= today);
    const specializations = detail.specializations || [];
    return {
      id: profile.id,
      name: profile.full_name || "Trainer",
      email: profile.email || "",
      phone: profile.phone || "",
      avatar: detail.avatar_url || profile.avatar_url || "",
      status: profile.status === "active" && detail.status === "active"
        ? "Aktif"
        : profile.status === "suspended" || detail.status === "suspended"
          ? "Ditangguhkan"
          : "Tidak aktif",
      accountStatus: profile.status || "inactive",
      specialties: specializations,
      permittedClassTypes: detail.permitted_class_types || [],
      specialty: specializations.join(" · ") || (detail.permitted_class_types || []).join(" · ") || "Spesialisasi belum diatur",
      bio: detail.bio || "",
      experience: Number(detail.experience_years || 0),
      rating: detail.rating == null ? "—" : Number(detail.rating).toFixed(1),
      sessions: events.length,
      schedule: upcoming ? `${upcoming.date} · ${upcoming.startTime} · ${upcoming.title}` : "Belum ada jadwal mendatang",
      events,
    };
  });
}

export async function updateAdminTrainerProfile(trainerId, profile) {
  const params = {
    p_user_id: trainerId,
    p_full_name: String(profile.name || "").trim(),
    p_phone: String(profile.phone || "").trim() || null,
    p_bio: String(profile.bio || "").trim() || null,
    p_experience_years: Math.max(0, Number(profile.experience) || 0),
    p_specializations: profile.specialties || [],
  };
  if (Array.isArray(profile.permittedClassTypes)) {
    params.p_permitted_class_types = profile.permittedClassTypes;
  }
  const { error } = await supabase.rpc("admin_update_trainer_profile", params);
  if (error) throw new Error(`Gagal menyimpan profil trainer: ${error.message}`);
}

export async function createAdminTrainerAccount(input) {
  const { data, error } = await supabase.functions.invoke("create-trainer-account", {
    body: {
      email: String(input.email || "").trim().toLowerCase(),
      password: input.password,
      fullName: String(input.fullName || "").trim(),
      phone: String(input.phone || "").trim(),
      bio: String(input.bio || "").trim(),
      experienceYears: Number(input.experienceYears) || 0,
      specializations: input.specializations || [],
    },
  });
  if (error) {
    let detail = data?.error || error.message;
    if (!data?.error && error.context && typeof error.context.json === "function") {
      try { detail = (await error.context.json())?.error || detail; } catch { /* use the invocation message */ }
    }
    throw new Error(`Gagal membuat akun trainer: ${detail}`);
  }
  return data;
}

export async function manageAdminTrainerAccount({ action, trainerId, email, status }) {
  const { data, error } = await supabase.functions.invoke("manage-trainer-account", {
    body: { action, trainerId, email: String(email || "").trim().toLowerCase(), status },
  });
  if (error) {
    let detail = data?.error || error.message;
    if (!data?.error && error.context && typeof error.context.json === "function") {
      try { detail = (await error.context.json())?.error || detail; } catch { /* use invocation message */ }
    }
    throw new Error(detail);
  }
  return data;
}
