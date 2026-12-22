import { supabase } from "../lib/supabaseClient";
import { fetchAdminTrainers, manageAdminTrainerAccount, updateAdminTrainerProfile } from "./adminTrainerSupabaseData";

export const TRAINER_PERMISSION_EVENT = "bugarhub:trainer-permission-requests-updated";
export const TRAINER_PROFILE_EVENT = "bugarhub:trainer-profile-changes-updated";
const REQUEST_COLUMNS = "id, trainer_id, request_type, category, payload, status, requested_at, reviewed_at, reviewed_by, resolution_note";

function mapRequest(row) {
  const payload = row.payload || {};
  return {
    id: row.id,
    trainerId: row.trainer_id,
    trainerName: payload.trainerName || "PT/Coach",
    trainerEmail: payload.trainerEmail || "",
    category: row.category || "",
    currentSpecialties: payload.currentSpecialties || [],
    currentProfile: payload.currentProfile || {},
    proposedProfile: payload.proposedProfile || {},
    type: row.request_type,
    status: row.status,
    requestedAt: row.requested_at,
    reviewedAt: row.reviewed_at,
    resolutionNote: row.resolution_note || "",
  };
}

export async function getTrainerPermissionRequests() {
  const { data, error } = await supabase.from("trainer_admin_requests").select(REQUEST_COLUMNS)
    .eq("request_type", "class_permission").order("requested_at", { ascending: false });
  if (error) throw new Error(`Gagal mengambil permintaan izin kelas: ${error.message}`);
  return (data || []).map(mapRequest);
}

export async function getTrainerProfileChangeRequests() {
  const { data, error } = await supabase.from("trainer_admin_requests").select(REQUEST_COLUMNS)
    .eq("request_type", "profile_change").order("requested_at", { ascending: false });
  if (error) throw new Error(`Gagal mengambil permintaan profil trainer: ${error.message}`);
  return (data || []).map(mapRequest);
}

export async function requestTrainerProfileChange(trainer, proposedProfile) {
  const trainerId = trainer?.id;
  if (!trainerId) return { ok: false, reason: "invalid_trainer" };
  if (!String(proposedProfile?.name || "").trim() || !String(proposedProfile?.email || "").trim()) return { ok: false, reason: "profile_required" };
  const payload = {
    trainerName: trainer.name || "PT/Coach",
    trainerEmail: trainer.email || "",
    currentProfile: { name: trainer.name || "", email: trainer.email || "", phone: trainer.phone || "", bio: trainer.bio || "", avatar: trainer.avatar || "" },
    proposedProfile: { name: String(proposedProfile.name).trim(), email: String(proposedProfile.email).trim().toLowerCase(), phone: String(proposedProfile.phone || "").trim(), bio: String(proposedProfile.bio || "").trim(), avatar: proposedProfile.avatar || "" },
  };
  const { data, error } = await supabase.from("trainer_admin_requests").insert({ trainer_id: trainerId, request_type: "profile_change", payload }).select(REQUEST_COLUMNS).single();
  if (error?.code === "23505") return { ok: false, reason: "already_pending" };
  if (error) throw new Error(`Permintaan profil gagal dikirim: ${error.message}`);
  return { ok: true, request: mapRequest(data) };
}

export async function requestTrainerPermission(trainer, category) {
  const trainerId = trainer?.id;
  const normalizedCategory = String(category || "").trim();
  if (!trainerId || !normalizedCategory) return { ok: false, reason: "invalid_request" };
  const specialties = Array.isArray(trainer.specialties) ? trainer.specialties : [];
  if (specialties.some((item) => item.toLowerCase() === normalizedCategory.toLowerCase())) return { ok: false, reason: "already_allowed" };

  const payload = { trainerName: trainer.name || "PT/Coach", trainerEmail: trainer.email || "", currentSpecialties: specialties };
  const { data, error } = await supabase.from("trainer_admin_requests").insert({ trainer_id: trainerId, request_type: "class_permission", category: normalizedCategory, payload }).select(REQUEST_COLUMNS).single();
  if (error?.code === "23505") return { ok: false, reason: "already_pending" };
  if (error) throw new Error(`Permintaan izin kelas gagal dikirim: ${error.message}`);
  return { ok: true, request: mapRequest(data) };
}

export async function resolveTrainerPermissionRequest(requestId, decision, note = "") {
  const { error } = await supabase.rpc("admin_resolve_trainer_request", { p_request_id: requestId, p_decision: decision, p_note: note });
  if (error) throw new Error(`Gagal memproses permintaan izin: ${error.message}`);
  return { ok: true };
}

export async function resolveTrainerProfileChangeRequest(requestId, decision, note = "") {
  if (!['approved', 'rejected'].includes(decision)) throw new Error("Keputusan permintaan tidak valid.");
  if (decision === "approved") {
    const { data: row, error: readError } = await supabase.from("trainer_admin_requests").select(REQUEST_COLUMNS).eq("id", requestId).eq("request_type", "profile_change").eq("status", "pending").maybeSingle();
    if (readError) throw new Error(`Gagal membaca permintaan profil: ${readError.message}`);
    if (!row) throw new Error("Permintaan profil sudah diproses atau tidak ditemukan.");
    const request = mapRequest(row);
    const trainer = (await fetchAdminTrainers()).find((item) => item.id === request.trainerId);
    if (!trainer) throw new Error("Akun trainer untuk permintaan ini tidak ditemukan.");

    const email = String(request.proposedProfile.email || trainer.email).trim().toLowerCase();
    if (email !== trainer.email.toLowerCase()) {
      await manageAdminTrainerAccount({ action: "update", trainerId: trainer.id, email, status: trainer.accountStatus });
    }
    await updateAdminTrainerProfile(trainer.id, {
      name: request.proposedProfile.name || trainer.name,
      phone: request.proposedProfile.phone ?? trainer.phone,
      bio: request.proposedProfile.bio ?? trainer.bio,
      experience: trainer.experience,
      specialties: trainer.specialties,
    });
  }
  const { error } = await supabase.rpc("admin_resolve_trainer_request", { p_request_id: requestId, p_decision: decision, p_note: note });
  if (error) throw new Error(`Gagal memproses permintaan profil: ${error.message}`);
  return { ok: true };
}

export function getTrainerProfileOverride() { return null; }
