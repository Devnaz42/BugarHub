import { apiRequest, getStoredAuthUser } from "../lib/apiClient";

export const TRAINER_PERMISSION_EVENT = "bugarhub:trainer-permission-requests-updated";
export const TRAINER_PROFILE_EVENT = "bugarhub:trainer-profile-changes-updated";

function getRequestsEndpoint(type) {
  const role = getStoredAuthUser()?.role || "";
  const base = role === "admin" ? "/admin/trainer-requests" : "/trainer/requests";
  return type ? `${base}?type=${encodeURIComponent(type)}` : base;
}

export async function getTrainerPermissionRequests() {
  const data = await apiRequest(getRequestsEndpoint("class_permission"));
  return data?.requests || [];
}

export async function getTrainerProfileChangeRequests() {
  const data = await apiRequest(getRequestsEndpoint("profile_change"));
  return data?.requests || [];
}

export async function requestTrainerProfileChange(trainer, proposedProfile) {
  const trainerId = trainer?.id;
  if (!trainerId) return { ok: false, reason: "invalid_trainer" };
  if (!String(proposedProfile?.name || "").trim() || !String(proposedProfile?.email || "").trim()) {
    return { ok: false, reason: "profile_required" };
  }

  try {
    const data = await apiRequest("/trainer/requests/profile-change", {
      method: "POST",
      body: {
        name: String(proposedProfile.name).trim(),
        email: String(proposedProfile.email).trim().toLowerCase(),
        phone: String(proposedProfile.phone || "").trim(),
        bio: String(proposedProfile.bio || "").trim(),
        avatar: proposedProfile.avatar || "",
      },
    });
    return { ok: true, request: data?.request };
  } catch (error) {
    if (error.status === 409 || error.code === "already_pending") {
      return { ok: false, reason: "already_pending" };
    }
    throw error;
  }
}

export async function requestTrainerPermission(trainer, category) {
  const trainerId = trainer?.id;
  const normalizedCategory = String(category || "").trim();
  if (!trainerId || !normalizedCategory) return { ok: false, reason: "invalid_request" };

  try {
    const data = await apiRequest("/trainer/requests/class-permission", {
      method: "POST",
      body: { category: normalizedCategory },
    });
    return { ok: true, request: data?.request };
  } catch (error) {
    if (error.status === 409 || error.code === "already_pending") {
      return { ok: false, reason: "already_pending" };
    }
    if (error.code === "already_allowed") {
      return { ok: false, reason: "already_allowed" };
    }
    throw error;
  }
}

export async function resolveTrainerPermissionRequest(requestId, decision, note = "") {
  await apiRequest(`/admin/trainer-requests/${encodeURIComponent(requestId)}/resolve`, {
    method: "POST",
    body: { decision, note },
  });
  return { ok: true };
}

export async function resolveTrainerProfileChangeRequest(requestId, decision, note = "") {
  if (!["approved", "rejected"].includes(decision)) {
    throw new Error("Keputusan permintaan tidak valid.");
  }

  await apiRequest(`/admin/trainer-requests/${encodeURIComponent(requestId)}/resolve`, {
    method: "POST",
    body: { decision, note },
  });
  return { ok: true };
}

export function getTrainerProfileOverride() {
  return null;
}
