import { apiGetMe, apiRequest } from "../lib/apiClient";

const MAX_AVATAR_SIZE = 1 * 1024 * 1024; // 1 MB
const ALLOWED_IMAGE_TYPES = new Set(["image/jpeg", "image/png", "image/webp"]);

export function getErrorMessage(error) {
  if (!error) return "Terjadi kesalahan yang tidak diketahui.";
  return error.message || "Terjadi kesalahan yang tidak diketahui.";
}

export async function getAuthenticatedUser() {
  const user = await apiGetMe();
  if (!user) {
    throw new Error("User belum login. Silakan login kembali.");
  }
  return user;
}

function mapProfile(row) {
  return {
    id: row.id,
    name: row.name || row.full_name || "",
    email: row.email || "",
    phone: row.phone || "",
    avatarUrl: row.avatarUrl || row.avatar_url || "",
    avatarDataUrl: "",
    role: row.role || "member",
  };
}

function notifyProfileUpdated(profile) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent("bugarhub-member-profile-updated", { detail: profile })
  );
}

export async function fetchCurrentMemberProfile() {
  const data = await apiRequest("/member/profile");
  if (!data?.profile) {
    throw new Error("Profil akun tidak ditemukan.");
  }
  return mapProfile(data.profile);
}

export async function updateCurrentMemberProfile({ fullName, phone }) {
  const normalizedName = String(fullName ?? "").trim();
  const normalizedPhone = String(phone ?? "").trim();

  if (!normalizedName) {
    throw new Error("Nama lengkap wajib diisi.");
  }
  if (normalizedName.length > 80) {
    throw new Error("Nama maksimal 80 karakter.");
  }
  if (normalizedPhone.length > 32) {
    throw new Error("Nomor telepon maksimal 32 karakter.");
  }

  const data = await apiRequest("/member/profile", {
    method: "PATCH",
    body: {
      full_name: normalizedName,
      phone: normalizedPhone || null,
    },
  });

  const profile = mapProfile(data.profile);
  notifyProfileUpdated(profile);
  return profile;
}

export async function uploadCurrentMemberAvatar(file) {
  if (!file) {
    throw new Error("Pilih file gambar terlebih dahulu.");
  }
  if (!ALLOWED_IMAGE_TYPES.has(file.type)) {
    throw new Error("Format gambar harus JPG, PNG, atau WEBP.");
  }
  if (file.size > MAX_AVATAR_SIZE) {
    throw new Error("Ukuran foto maksimal 1 MB.");
  }

  const formData = new FormData();
  formData.append("avatar", file);

  const data = await apiRequest("/member/profile/avatar", {
    method: "POST",
    body: formData,
    isFormData: true,
  });

  const profile = mapProfile(data.profile);
  notifyProfileUpdated(profile);
  return profile;
}

export async function removeCurrentMemberAvatar() {
  const data = await apiRequest("/member/profile/avatar", {
    method: "DELETE",
  });

  const profile = mapProfile(data.profile);
  notifyProfileUpdated(profile);
  return profile;
}
