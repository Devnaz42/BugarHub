import { apiRequest } from "../lib/apiClient";

export async function fetchCurrentTrainerProfile() {
  const data = await apiRequest("/trainer/profile");
  if (!data?.profile) {
    throw new Error("Profil trainer belum tersedia di database.");
  }
  return data.profile;
}

export async function uploadCurrentTrainerAvatar(file) {
  if (!file) throw new Error("Pilih foto terlebih dahulu.");
  if (!["image/jpeg", "image/png", "image/webp"].includes(file.type)) {
    throw new Error("Format foto harus JPG atau PNG.");
  }
  if (file.size > 1024 * 1024) {
    throw new Error("Ukuran foto maksimal 1 MB.");
  }

  const formData = new FormData();
  formData.append("avatar", file);

  const data = await apiRequest("/trainer/profile/avatar", {
    method: "POST",
    body: formData,
    isFormData: true,
  });

  if (!data?.avatarUrl) {
    throw new Error("URL foto profil tidak tersedia.");
  }

  return data.avatarUrl;
}
