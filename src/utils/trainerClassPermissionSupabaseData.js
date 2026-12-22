import { supabase } from "../lib/supabaseClient";

// Kolom tabel trainer_class_permission_requests
const REQUEST_COLUMNS = [
  "id",
  "trainer_id",
  "class_type",
  "status",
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

// Mengubah data database menjadi format frontend
// (sama dengan format permintaan lama di localStorage).
function mapRequest(row, trainerProfiles = new Map()) {
  const profile = trainerProfiles.get(row.trainer_id);

  return {
    id: row.id,
    trainerId: row.trainer_id,
    trainerName: profile?.full_name || "PT/Coach",
    trainerEmail: profile?.email || "",
    category: row.class_type,
    status: row.status,
    requestedAt: row.requested_at,
    reviewedAt: row.reviewed_at,
    reviewedBy: row.reviewed_by,
  };
}

// Trainer: mengambil seluruh permintaan izin kelas miliknya.
export async function fetchCurrentTrainerClassPermissionRequests() {
  const user = await getAuthenticatedUser();

  const { data, error } = await supabase
    .from("trainer_class_permission_requests")
    .select(REQUEST_COLUMNS)
    .eq("trainer_id", user.id)
    .order("requested_at", { ascending: false });

  if (error) {
    throw new Error(`Gagal mengambil permintaan izin kelas: ${error.message}`);
  }

  return (data || []).map((row) => mapRequest(row));
}

// Trainer: mengirim permintaan izin jenis kelas ke Admin.
// Mengembalikan { ok, reason, request } seperti fungsi lama.
export async function createTrainerClassPermissionRequest(category, permittedClassTypes = []) {
  const classType = String(category || "").trim();

  if (!classType) {
    return { ok: false, reason: "invalid_category" };
  }

  if (
    permittedClassTypes.some(
      (item) => String(item).toLowerCase() === classType.toLowerCase()
    )
  ) {
    return { ok: false, reason: "already_allowed" };
  }

  const user = await getAuthenticatedUser();

  const { data: existing, error: existingError } = await supabase
    .from("trainer_class_permission_requests")
    .select(REQUEST_COLUMNS)
    .eq("trainer_id", user.id)
    .eq("class_type", classType)
    .eq("status", "pending")
    .limit(1)
    .maybeSingle();

  if (existingError) {
    throw new Error(`Gagal memeriksa permintaan izin kelas: ${existingError.message}`);
  }

  if (existing) {
    return { ok: false, reason: "already_pending", request: mapRequest(existing) };
  }

  const { data, error } = await supabase
    .from("trainer_class_permission_requests")
    .insert({ trainer_id: user.id, class_type: classType })
    .select(REQUEST_COLUMNS)
    .single();

  if (error) {
    // Unique index: sudah ada permintaan pending untuk jenis kelas ini.
    if (error.code === "23505") {
      return { ok: false, reason: "already_pending" };
    }

    throw new Error(`Gagal mengirim permintaan izin kelas: ${error.message}`);
  }

  return { ok: true, request: mapRequest(data) };
}

// Admin: mengambil permintaan izin kelas yang masih menunggu,
// beserta nama Trainer dari tabel profiles.
export async function fetchPendingTrainerClassPermissionRequests() {
  const { data, error } = await supabase
    .from("trainer_class_permission_requests")
    .select(REQUEST_COLUMNS)
    .eq("status", "pending")
    .order("requested_at", { ascending: false });

  if (error) {
    throw new Error(`Gagal mengambil permintaan izin kelas: ${error.message}`);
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
// Persetujuan sekaligus menambahkan jenis kelas ke
// trainer_profiles.permitted_class_types secara atomik.
export async function resolveTrainerClassPermissionRequest(requestId, decision) {
  if (!["approved", "rejected"].includes(decision)) {
    return { ok: false, reason: "invalid_decision" };
  }

  if (!requestId) {
    return { ok: false, reason: "not_pending" };
  }

  const { data, error } = await supabase.rpc(
    "resolve_trainer_class_permission_request",
    {
      p_request_id: requestId,
      p_decision: decision,
    }
  );

  if (error) {
    console.error("Resolve class permission request error:", error);
    return { ok: false, reason: "not_pending", error: error.message };
  }

  return { ok: true, request: data ? mapRequest(data) : null };
}
