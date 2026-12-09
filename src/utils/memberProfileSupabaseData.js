
import { supabase } from "../lib/supabaseClient";

// Konfigurasi
const PROFILE_COLUMNS =
  "id, full_name, email, phone, avatar_url, role";

const AVATAR_BUCKET =
  import.meta.env.VITE_SUPABASE_AVATAR_BUCKET || "avatars.";
const MAX_AVATAR_SIZE = 1 * 1024 * 1024; // 1 MB

const ALLOWED_IMAGE_TYPES = {
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

// Membentuk pesan error yang informatif
export function getErrorMessage(error) {
  if (!error) return "Terjadi kesalahan yang tidak diketahui.";

  return [
    error.message,
    error.details,
    error.hint,
    error.code ? `Code: ${error.code}` : "",
  ]
    .filter(Boolean)
    .join(" | ");
}

// Mengambil user yang sedang login
export async function getAuthenticatedUser() {
  const { data, error } = await supabase.auth.getUser();

  if (error) {
    throw new Error(
      `Gagal memeriksa autentikasi: ${getErrorMessage(error)}`
    );
  }

  if (!data.user) {
    throw new Error(
      "User belum login. Silakan login kembali."
    );
  }

  return data.user;
}

// Format data Supabase untuk frontend
function mapProfile(row, fallbackEmail = "") {
  return {
    id: row.id,
    name: row.full_name || "",
    email: row.email || fallbackEmail || "",
    phone: row.phone || "",
    avatarUrl: row.avatar_url || "",
    avatarDataUrl: "",
    role: row.role || "member",
  };
}

// Sinkronisasi perubahan profil ke MemberHeader
function notifyProfileUpdated(profile) {
  if (typeof window === "undefined") return;

  window.dispatchEvent(
    new CustomEvent("bugarhub-member-profile-updated", {
      detail: profile,
    })
  );

  window.dispatchEvent(
    new CustomEvent("bugarhub-demo-member-updated", {
      detail: profile,
    })
  );
}

// Mengambil profil dari database
async function getProfileRow(user) {
  const { data, error } = await supabase
    .from("profiles")
    .select(PROFILE_COLUMNS)
    .eq("id", user.id)
    .maybeSingle();

  if (error) {
    throw new Error(
      `Gagal membaca tabel profiles: ${getErrorMessage(error)}`
    );
  }

  if (!data) {
    throw new Error(
      "Profil tidak ditemukan. Pastikan profiles.id sama dengan ID pengguna Supabase Auth."
    );
  }

  return data;
}

// Mengambil profil member yang sedang login
export async function fetchCurrentMemberProfile() {
  const user = await getAuthenticatedUser();
  const row = await getProfileRow(user);

  return mapProfile(row, user.email);
}

// Menyimpan nama dan nomor telepon
export async function updateCurrentMemberProfile({
  fullName,
  phone,
}) {
  const user = await getAuthenticatedUser();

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

  const { data, error } = await supabase
    .from("profiles")
    .update({
      full_name: normalizedName,
      phone: normalizedPhone || null,
    })
    .eq("id", user.id)
    .select(PROFILE_COLUMNS)
    .maybeSingle();

  if (error) {
    throw new Error(
      `PROFILE_UPDATE: ${getErrorMessage(error)}`
    );
  }

  if (!data) {
    throw new Error(
      "PROFILE_UPDATE: Tidak ada profil yang berhasil diperbarui. Periksa RLS dan ID pengguna."
    );
  }

  const profile = mapProfile(data, user.email);

  notifyProfileUpdated(profile);

  return profile;
}

// Mengambil path foto dari URL Supabase Storage
function getAvatarStoragePath(publicUrl) {
  if (!publicUrl) return null;

  const marker =
    `/storage/v1/object/public/${AVATAR_BUCKET}/`;

  const index = publicUrl.indexOf(marker);

  if (index === -1) return null;

  const encodedPath = publicUrl
    .slice(index + marker.length)
    .split("?")[0];

  try {
    return decodeURIComponent(encodedPath);
  } catch {
    return encodedPath;
  }
}

// Upload foto profil ke Supabase Storage
export async function uploadCurrentMemberAvatar(file) {
  let stage = "AUTHENTICATION";
  let uploadedPath = null;

  try {
    // 1. Memastikan sesi login
    const user = await getAuthenticatedUser();

    if (!file) {
      throw new Error("Pilih foto terlebih dahulu.");
    }

    const extension = ALLOWED_IMAGE_TYPES[file.type];

    if (!extension) {
      throw new Error(
        "Format foto harus JPG, PNG, atau WEBP."
      );
    }

    if (file.size > MAX_AVATAR_SIZE) {
      throw new Error(
        "Ukuran foto maksimal 1 MB."
      );
    }

    // 2. Membaca profil saat ini
    stage = "READ_PROFILE";

    const currentProfile = await getProfileRow(user);

    // 3. Membuat lokasi file berdasarkan UID
    stage = "PREPARE_UPLOAD";

    const uniqueId =
      typeof crypto !== "undefined" &&
      typeof crypto.randomUUID === "function"
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random()
            .toString(36)
            .slice(2)}`;

    const filePath = `${user.id}/${uniqueId}.${extension}`;

    // 4. Upload file ke Storage
    stage = "STORAGE_INSERT";

    const { data: uploadData, error: uploadError } =
      await supabase.storage
        .from(AVATAR_BUCKET)
        .upload(filePath, file, {
          cacheControl: "3600",
          contentType: file.type,
          upsert: false,
        });

    if (uploadError) {
      throw uploadError;
    }

    uploadedPath = uploadData.path;

    // 5. Mengambil public URL
    stage = "GET_PUBLIC_URL";

    const { data: publicData } = supabase.storage
      .from(AVATAR_BUCKET)
      .getPublicUrl(filePath);

    const avatarUrl = publicData?.publicUrl;

    if (!avatarUrl) {
      throw new Error("Public URL foto tidak ditemukan.");
    }

    // 6. Menyimpan URL ke tabel profiles
    stage = "PROFILE_UPDATE";

    const { data, error: updateError } = await supabase
      .from("profiles")
      .update({
        avatar_url: avatarUrl,
      })
      .eq("id", user.id)
      .select(PROFILE_COLUMNS)
      .maybeSingle();

    if (updateError) {
      throw updateError;
    }

    if (!data) {
      throw new Error(
        "Profil tidak diperbarui. Periksa RLS profiles_update_self."
      );
    }

    const profile = mapProfile(data, user.email);

    // 7. Sinkronisasi profil ke header
    stage = "PROFILE_SYNC";

    notifyProfileUpdated(profile);

    // 8. Hapus foto lama setelah penyimpanan baru berhasil
    const oldPath = getAvatarStoragePath(
      currentProfile.avatar_url
    );

    if (
      oldPath &&
      oldPath.startsWith(`${user.id}/`) &&
      oldPath !== filePath
    ) {
      const { error: removeOldError } =
        await supabase.storage
          .from(AVATAR_BUCKET)
          .remove([oldPath]);

      if (removeOldError) {
        console.warn(
          "Foto lama belum berhasil dihapus:",
          removeOldError
        );
      }
    }

    return profile;
  } catch (error) {
    console.error(
      `[AVATAR FAILED AT: ${stage}]`,
      error
    );

    // Jika upload berhasil tetapi update profil gagal,
    // hapus file baru agar tidak menjadi file yatim.
    if (
      uploadedPath &&
      (stage === "PROFILE_UPDATE" ||
        stage === "PROFILE_SYNC")
    ) {
      const { error: cleanupError } =
        await supabase.storage
          .from(AVATAR_BUCKET)
          .remove([uploadedPath]);

      if (cleanupError) {
        console.error(
          "Gagal membersihkan foto sementara:",
          cleanupError
        );
      }
    }

    throw new Error(
      `[${stage}] ${getErrorMessage(error)}`
    );
  }
}

// Menghapus foto profil
export async function removeCurrentMemberAvatar() {
  const user = await getAuthenticatedUser();

  const currentProfile = await getProfileRow(user);

  const oldPath = getAvatarStoragePath(
    currentProfile.avatar_url
  );

  // Kosongkan avatar_url di database dahulu
  const { data, error } = await supabase
    .from("profiles")
    .update({
      avatar_url: null,
    })
    .eq("id", user.id)
    .select(PROFILE_COLUMNS)
    .maybeSingle();

  if (error) {
    throw new Error(
      `PROFILE_UPDATE: ${getErrorMessage(error)}`
    );
  }

  if (!data) {
    throw new Error(
      "Tidak ada profil yang berhasil diperbarui."
    );
  }

  const profile = mapProfile(data, user.email);

  notifyProfileUpdated(profile);

  // Hapus file hanya jika berada di folder pengguna sendiri
  if (oldPath && oldPath.startsWith(`${user.id}/`)) {
    const { error: removeError } =
      await supabase.storage
        .from(AVATAR_BUCKET)
        .remove([oldPath]);

    if (removeError) {
      console.warn(
        "URL foto sudah dihapus dari profil, tetapi file Storage belum terhapus:",
        removeError
      );
    }
  }

  return profile;
}
