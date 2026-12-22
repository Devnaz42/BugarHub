import { apiForgotPassword, apiRequest } from "../lib/apiClient";

export async function fetchCurrentAdminProfile() {
  return apiRequest("/admin/profile");
}

export async function saveCurrentAdminProfile({ fullName, phone }) {
  const data = await apiRequest("/admin/profile", {
    method: "PATCH",
    body: {
      fullName: String(fullName || "").trim(),
      phone: String(phone || "").trim() || null,
    },
  });
  return data?.profile;
}

export async function requestCurrentAdminEmailChange(email) {
  const nextEmail = String(email || "").trim().toLowerCase();
  if (!nextEmail) throw new Error("Email wajib diisi.");
  return apiRequest("/admin/profile/email", {
    method: "PUT",
    body: { email: nextEmail },
  });
}

export async function updateCurrentAdminPassword({ currentPassword, newPassword }) {
  await apiRequest("/admin/profile/password", {
    method: "PUT",
    body: { currentPassword, newPassword },
  });
}

export async function sendCurrentAdminPasswordReset(email) {
  const address = String(email || "").trim().toLowerCase();
  if (!address) throw new Error("Email akun belum tersedia.");
  const redirectTo = `${window.location.origin}/admin/reset-password`;
  await apiForgotPassword({ email: address, redirectTo });
}

export async function uploadCurrentAdminAvatar(file) {
  if (!file) throw new Error("Pilih foto terlebih dahulu.");
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Foto harus berformat JPG atau PNG.");
  }
  if (file.size > 1024 * 1024) {
    throw new Error("Ukuran foto maksimal 1 MB.");
  }

  const formData = new FormData();
  formData.append("avatar", file);

  const data = await apiRequest("/admin/profile/avatar", {
    method: "POST",
    body: formData,
    isFormData: true,
  });

  if (!data?.avatarUrl) {
    throw new Error("URL foto profil tidak tersedia.");
  }

  return data.avatarUrl;
}

export async function saveCurrentAdminSettings(settings) {
  const data = await apiRequest("/admin/profile/settings", {
    method: "PUT",
    body: {
      weeklyReport: Boolean(settings.weeklyReport),
      classReminders: Boolean(settings.classReminders),
      workoutTips: Boolean(settings.workoutTips),
      accountAlerts: Boolean(settings.accountAlerts),
    },
  });

  return data?.settings;
}
