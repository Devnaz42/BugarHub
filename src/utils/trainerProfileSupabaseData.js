import { supabase } from "../lib/supabaseClient";

const AVATAR_BUCKET = import.meta.env.VITE_SUPABASE_AVATAR_BUCKET || "avatars.";

async function getCurrentTrainerId() {
  const { data, error } = await supabase.auth.getUser();
  if (error || !data.user) throw new Error(error?.message || "Sesi trainer tidak ditemukan.");
  return data.user.id;
}

function getOwnedAvatarPath(publicUrl, userId) {
  const marker = `/storage/v1/object/public/${AVATAR_BUCKET}/`;
  const index = String(publicUrl || "").indexOf(marker);
  if (index < 0) return null;
  const path = decodeURIComponent(String(publicUrl).slice(index + marker.length).split("?")[0]);
  return path.startsWith(`${userId}/`) ? path : null;
}

export async function fetchCurrentTrainerProfile() {
  const userId = await getCurrentTrainerId();
  const [profileResult, trainerResult] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email, phone, status").eq("id", userId).maybeSingle(),
    supabase.from("trainer_profiles").select("bio, experience_years, specializations, avatar_url, status").eq("user_id", userId).maybeSingle(),
  ]);
  if (profileResult.error) throw new Error(profileResult.error.message);
  if (trainerResult.error) throw new Error(trainerResult.error.message);
  if (!profileResult.data || !trainerResult.data) throw new Error("Profil trainer belum tersedia di database.");
  return {
    id: userId,
    name: profileResult.data.full_name || "",
    email: profileResult.data.email || "",
    phone: profileResult.data.phone || "",
    avatar: trainerResult.data.avatar_url || profileResult.data.avatar_url || "",
    bio: trainerResult.data.bio || "",
    experience: Number(trainerResult.data.experience_years || 0),
    specialties: trainerResult.data.specializations || [],
    status: profileResult.data.status,
    trainerStatus: trainerResult.data.status,
  };
}

export async function uploadCurrentTrainerAvatar(file) {
  const userId = await getCurrentTrainerId();
  if (!file) throw new Error("Pilih foto terlebih dahulu.");
  const extensions = { "image/jpeg": "jpg", "image/png": "png" };
  const extension = extensions[file.type];
  if (!extension) throw new Error("Format foto harus JPG atau PNG.");
  if (file.size > 1024 * 1024) throw new Error("Ukuran foto maksimal 1 MB.");

  const [currentTrainerResult, currentProfileResult] = await Promise.all([
    supabase.from("trainer_profiles").select("avatar_url").eq("user_id", userId).maybeSingle(),
    supabase.from("profiles").select("avatar_url").eq("id", userId).maybeSingle(),
  ]);
  const readError = currentTrainerResult.error || currentProfileResult.error;
  if (readError) throw new Error(readError.message);
  if (!currentTrainerResult.data || !currentProfileResult.data) throw new Error("Profil trainer tidak ditemukan.");

  const path = `${userId}/${crypto.randomUUID()}.${extension}`;
  const { error: uploadError } = await supabase.storage.from(AVATAR_BUCKET).upload(path, file, {
    cacheControl: "3600", contentType: file.type, upsert: false,
  });
  if (uploadError) throw new Error(`Foto gagal diunggah: ${uploadError.message}`);
  const { data: publicUrlData } = supabase.storage.from(AVATAR_BUCKET).getPublicUrl(path);
  const avatarUrl = publicUrlData?.publicUrl;
  if (!avatarUrl) {
    await supabase.storage.from(AVATAR_BUCKET).remove([path]);
    throw new Error("URL foto profil tidak tersedia.");
  }

  const { data: savedProfile, error: profileError } = await supabase
    .from("profiles").update({ avatar_url: avatarUrl }).eq("id", userId).select("id").maybeSingle();
  if (profileError || !savedProfile) {
    await supabase.storage.from(AVATAR_BUCKET).remove([path]);
    throw new Error(profileError?.message || "Foto profil akun tidak dapat diperbarui.");
  }
  const { data: savedTrainer, error: trainerError } = await supabase
    .from("trainer_profiles").update({ avatar_url: avatarUrl }).eq("user_id", userId).select("user_id").maybeSingle();
  if (trainerError || !savedTrainer) {
    await supabase.from("profiles").update({ avatar_url: currentProfileResult.data.avatar_url }).eq("id", userId);
    await supabase.storage.from(AVATAR_BUCKET).remove([path]);
    throw new Error(trainerError?.message || "Foto trainer tidak dapat diperbarui.");
  }

  const oldPaths = [...new Set([
    getOwnedAvatarPath(currentTrainerResult.data.avatar_url, userId),
    getOwnedAvatarPath(currentProfileResult.data.avatar_url, userId),
  ].filter((oldPath) => oldPath && oldPath !== path))];
  if (oldPaths.length) {
    const { error: removeError } = await supabase.storage.from(AVATAR_BUCKET).remove(oldPaths);
    if (removeError) console.warn("Foto profil trainer lama belum berhasil dihapus:", removeError);
  }
  return avatarUrl;
}
