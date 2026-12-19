import { supabase } from "../lib/supabaseClient";

// Kolom tabel trainer_profile_change_requests
const REQUEST_COLUMNS = [
  "id",
  "trainer_id",
  "current_profile",
  "proposed_profile",
  "status",
  "resolution_note",
  "requested_at",
  "reviewed_at",
  "reviewed_by",
].join(",");

// Mengambil user yang sedang login
async function getAuthenticatedUser() {
  const { data, error } = await supabase.auth.getUser();

  if (error) {
    throw new Error(`Gagal memeriksa sesi login: ${error.message}`);
  }

  if (!data.user) {
    throw new Error("Sesi login tidak ditemukan. Silakan login kembali.");
  }

  return data.user;
}

function cleanProfile(profile = {}) {
  return {
    name: String(profile?.name || "").trim(),
    email: String(profile?.email || "").trim(),
    phone: String(profile?.phone || "").trim(),
    bio: String(profile?.bio || "").trim(),
    avatar: profile?.avatar || "",
  };
}

// Mengubah data database menjadi format frontend
// (sama dengan format permintaan lama di localStorage).
function mapRequest(row, trainerProfiles = new Map()) {
  const profile = trainerProfiles.get(row.trainer_id);
  const current = row.current_profile || {};

  return {
    id: row.id,
    type: "profile_change",
    trainerId: row.trainer_id,
    trainerName: profile?.full_name || current.name || "PT/Coach",
    trainerEmail: profile?.email || current.email || "",
    currentProfile: cleanProfile(current),
    proposedProfile: cleanProfile(row.proposed_profile),
    status: row.status,
    requestedAt: row.requested_at,
    reviewedAt: row.reviewed_at,
    reviewedBy: row.reviewed_by,
    resolutionNote: row.resolution_note || "",
  };
}

// Trainer: mengambil seluruh permintaan perubahan profil miliknya.
export async function fetchCurrentTrainerProfileChangeRequests() {
  const user = await getAuthenticatedUser();

  const { data, error } = await supabase
    .from("trainer_profile_change_requests")
    .select(REQUEST_COLUMNS)
    .eq("trainer_id", user.id)
    .order("requested_at", { ascending: false });

  if (error) {
    throw new Error(`Gagal mengambil permintaan perubahan profil: ${error.message}`);
  }

  return (data || []).map((row) => mapRequest(row));
}

// Trainer: mengirim permintaan perubahan profil ke Admin.
// Mengembalikan { ok, reason, request } seperti fungsi lama.
export async function requestTrainerProfileChange(trainer, proposedProfile) {
  const proposed = cleanProfile(proposedProfile);
  if (!proposed.name) return { ok: false, reason: "name_required" };
  if (!proposed.email) return { ok: false, reason: "email_required" };

  const user = await getAuthenticatedUser();

  const { data: existing, error: existingError } = await supabase
    .from("trainer_profile_change_requests")
    .select(REQUEST_COLUMNS)
    .eq("trainer_id", user.id)
    .eq("status", "pending")
    .limit(1)
    .maybeSingle();

  if (existingError) {
    throw new Error(`Gagal memeriksa permintaan perubahan profil: ${existingError.message}`);
  }

  if (existing) {
    return { ok: false, reason: "already_pending", request: mapRequest(existing) };
  }

  const { data, error } = await supabase
    .from("trainer_profile_change_requests")
    .insert({
      trainer_id: user.id,
      current_profile: cleanProfile(trainer),
      proposed_profile: proposed,
    })
    .select(REQUEST_COLUMNS)
    .single();

  if (error) {
    // Unique index: sudah ada permintaan pending.
    if (error.code === "23505") {
      return { ok: false, reason: "already_pending" };
    }

    throw new Error(`Gagal mengirim permintaan perubahan profil: ${error.message}`);
  }

  return { ok: true, request: mapRequest(data) };
}

// Admin: mengambil permintaan perubahan profil yang masih menunggu,
// beserta nama Trainer dari tabel profiles.
export async function fetchPendingTrainerProfileChangeRequests() {
  const { data, error } = await supabase
    .from("trainer_profile_change_requests")
    .select(REQUEST_COLUMNS)
    .eq("status", "pending")
    .order("requested_at", { ascending: false });

  if (error) {
    throw new Error(`Gagal mengambil permintaan perubahan profil: ${error.message}`);
  }

  const rows = data || [];
  const trainerIds = [...new Set(rows.map((row) => row.trainer_id))];
  const trainerProfiles = new Map();

  if (trainerIds.length > 0) {
    const { data: profiles, error: profileError } = await supabase
      .from("profiles")
      .select("id, full_name, email")
      .in("id", trainerIds);

    if (profileError) {
      throw new Error(`Gagal mengambil profil Trainer: ${profileError.message}`);
    }

    (profiles || []).forEach((profile) => {
      trainerProfiles.set(profile.id, profile);
    });
  }

  return rows.map((row) => mapRequest(row, trainerProfiles));
}

// Admin: menyetujui atau menolak permintaan melalui RPC database.
// Persetujuan sekaligus menulis profil ke profiles / trainer_profiles secara atomik.
export async function resolveTrainerProfileChangeRequest(requestId, decision) {
  if (!["approved", "rejected"].includes(decision)) {
    return { ok: false, reason: "invalid_decision" };
  }

  if (!requestId) {
    return { ok: false, reason: "not_pending" };
  }

  const { data, error } = await supabase.rpc(
    "resolve_trainer_profile_change_request",
    {
      p_request_id: requestId,
      p_decision: decision,
    }
  );

  if (error) {
    console.error("Resolve profile change request error:", error);
    return { ok: false, reason: "not_pending", error: error.message };
  }

  return { ok: true, request: data ? mapRequest(data) : null };
}

// Trainer: membaca profil yang berlaku (hasil persetujuan Admin) dari database.
export async function fetchCurrentTrainerProfile() {
  const user = await getAuthenticatedUser();

  const [profileResult, trainerResult] = await Promise.all([
    supabase
      .from("profiles")
      .select("full_name, email, phone, avatar_url")
      .eq("id", user.id)
      .maybeSingle(),
    supabase
      .from("trainer_profiles")
      .select("bio, avatar_url, specializations")
      .eq("user_id", user.id)
      .maybeSingle(),
  ]);

  if (profileResult.error) {
    throw new Error(`Gagal mengambil profil Trainer: ${profileResult.error.message}`);
  }

  if (trainerResult.error) {
    throw new Error(`Gagal mengambil profil Trainer: ${trainerResult.error.message}`);
  }

  const profile = profileResult.data;
  const trainerProfile = trainerResult.data;
  if (!profile) return null;

  return {
    name: profile.full_name || "",
    email: profile.email || user.email || "",
    phone: profile.phone || "",
    bio: trainerProfile?.bio || "",
    avatar: trainerProfile?.avatar_url || profile.avatar_url || "",
    specialties: trainerProfile?.specializations || [],
  };
}

// Admin: membaca profil semua Trainer dari database (untuk halaman Kelola Trainer).
export async function fetchTrainerProfilesForAdmin() {
  const { data: trainerRows, error: trainerError } = await supabase
    .from("trainer_profiles")
    .select("user_id, bio, avatar_url, experience_years, specializations");

  if (trainerError) {
    throw new Error(`Gagal mengambil profil Trainer: ${trainerError.message}`);
  }

  const rows = trainerRows || [];
  const ids = rows.map((row) => row.user_id);
  if (ids.length === 0) return [];

  const { data: profiles, error: profileError } = await supabase
    .from("profiles")
    .select("id, full_name, email, phone, avatar_url")
    .in("id", ids);

  if (profileError) {
    throw new Error(`Gagal mengambil profil Trainer: ${profileError.message}`);
  }

  const byId = new Map((profiles || []).map((profile) => [profile.id, profile]));

  return rows
    .filter((row) => byId.has(row.user_id))
    .map((row) => {
      const profile = byId.get(row.user_id);
      return {
        id: row.user_id,
        name: profile.full_name || "",
        email: profile.email || "",
        phone: profile.phone || "",
        bio: row.bio || "",
        avatar: row.avatar_url || profile.avatar_url || "",
        specialties: row.specializations || [],
        experience: row.experience_years ?? undefined,
      };
    });
}

// Admin: mengubah profil Trainer secara langsung lewat RPC.
// Permintaan pending milik Trainer tersebut otomatis menjadi "superseded".
export async function adminUpdateTrainerProfile(trainerId, profile) {
  const { error } = await supabase.rpc("admin_update_trainer_profile", {
    p_trainer_id: trainerId,
    p_full_name: String(profile?.name || "").trim(),
    p_email: String(profile?.email || "").trim(),
    p_phone: String(profile?.phone || "").trim(),
    p_bio: String(profile?.bio || "").trim(),
    p_avatar: profile?.avatar || "",
    p_specializations: Array.isArray(profile?.specialties) ? profile.specialties : null,
    p_experience_years: Number.isFinite(Number(profile?.experience)) ? Number(profile.experience) : null,
  });

  if (error) {
    throw new Error(`Gagal memperbarui profil Trainer: ${error.message}`);
  }
}
