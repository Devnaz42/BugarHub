import { apiRequest } from "../lib/apiClient";

export async function fetchAdminTrainers() {
  const data = await apiRequest("/admin/trainers");
  return data?.trainers || [];
}

export async function updateAdminTrainerProfile(trainerId, profile) {
  const body = {
    name: String(profile.name || "").trim(),
    phone: String(profile.phone || "").trim() || null,
    bio: String(profile.bio || "").trim() || null,
    experience: Math.max(0, Number(profile.experience) || 0),
    specialties: profile.specialties || [],
  };

  if (Array.isArray(profile.permittedClassTypes)) {
    body.permittedClassTypes = profile.permittedClassTypes;
  }

  await apiRequest(`/admin/trainers/${encodeURIComponent(trainerId)}/profile`, {
    method: "PATCH",
    body,
  });
}

export async function createAdminTrainerAccount(input) {
  return apiRequest("/admin/trainers", {
    method: "POST",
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
}

export async function manageAdminTrainerAccount({ action, trainerId, email, status }) {
  return apiRequest(`/admin/trainers/${encodeURIComponent(trainerId)}/manage`, {
    method: "POST",
    body: {
      action,
      email: String(email || "").trim().toLowerCase(),
      status,
    },
  });
}
