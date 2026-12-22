import { supabase } from "../lib/supabaseClient";

const AVATAR_BUCKET = import.meta.env.VITE_SUPABASE_AVATAR_BUCKET || "avatars.";

const DEFAULT_SETTINGS = {
  weeklyReport: true,
  classReminders: true,
  accountAlerts: true,
  workoutTips: false,
};

async function getCurrentAdminId() {
  const { data, error } = await supabase.auth.getUser();
  if (error) throw new Error(`Gagal memeriksa sesi admin: ${error.message}`);
  if (!data.user) throw new Error("Sesi login tidak ditemukan. Silakan login kembali.");
  return data.user.id;
}

export async function fetchCurrentAdminProfile() {
  const userId = await getCurrentAdminId();
  const [profileResult, settingsResult] = await Promise.all([
    supabase.from("profiles").select("id, full_name, email, phone, avatar_url, role, status").eq("id", userId).maybeSingle(),
    supabase.from("user_settings").select("weekly_report, class_reminders, workout_tips, account_alerts").eq("user_id", userId).maybeSingle(),
  ]);
  if (profileResult.error) throw new Error(`Gagal mengambil profil admin: ${profileResult.error.message}`);
  if (settingsResult.error) throw new Error(`Gagal mengambil preferensi: ${settingsResult.error.message}`);
  if (!profileResult.data || profileResult.data.role !== "admin") throw new Error("Profil Admin tidak ditemukan atau akun tidak memiliki akses Admin.");

  return {
    profile: {
      id: userId,
      fullName: profileResult.data.full_name || "",
      email: profileResult.data.email || "",
      phone: profileResult.data.phone || "",
      avatarUrl: profileResult.data.avatar_url || "",
      role: profileResult.data.role,
      status: profileResult.data.status,
    },
    settings: {
      weeklyReport: settingsResult.data?.weekly_report ?? DEFAULT_SETTINGS.weeklyReport,
      classReminders: settingsResult.data?.class_reminders ?? DEFAULT_SETTINGS.classReminders,
      accountAlerts: settingsResult.data?.account_alerts ?? DEFAULT_SETTINGS.accountAlerts,
      workoutTips: settingsResult.data?.workout_tips ?? DEFAULT_SETTINGS.workoutTips,
    },
  };
}

export async function saveCurrentAdminProfile({ fullName, phone }) {
  const userId = await getCurrentAdminId();
  const { data, error } = await supabase
    .from("profiles")
    .update({ full_name: String(fullName || "").trim(), phone: String(phone || "").trim() || null })
    .eq("id", userId)
    .eq("role", "admin")
    .select("id, full_name, email, phone, avatar_url, role, status")
    .maybeSingle();
  if (error) throw new Error(`Gagal menyimpan profil admin: ${error.message}`);
  if (!data) throw new Error("Profil tidak tersimpan. Periksa akses akun Admin.");
  return { id: data.id, fullName: data.full_name || "", email: data.email || "", phone: data.phone || "", avatarUrl: data.avatar_url || "", role: data.role, status: data.status };
}

export async function requestCurrentAdminEmailChange(email) {
  const nextEmail = String(email || "").trim().toLowerCase();
  if (!nextEmail) throw new Error("Email wajib diisi.");
  const { data, error } = await supabase.auth.updateUser({ email: nextEmail });
  if (error) throw new Error(`Gagal memperbarui email: ${error.message}`);
  return { email: data.user?.email || nextEmail, pendingEmail: data.user?.new_email || "" };
}

export async function updateCurrentAdminPassword({ currentPassword, newPassword }) {
  const { error } = await supabase.auth.updateUser({ password: newPassword, current_password: currentPassword });
  if (error) throw new Error(`Gagal memperbarui kata sandi: ${error.message}`);
}

export async function sendCurrentAdminPasswordReset(email) {
  const address = String(email || "").trim().toLowerCase();
  if (!address) throw new Error("Email akun belum tersedia.");
  const redirectTo = `${window.location.origin}/admin/reset-password`;
  const { error } = await supabase.auth.resetPasswordForEmail(address, { redirectTo });
  if (error) throw new Error(`Tautan reset password gagal dikirim: ${error.message}`);
}

function getOwnedAvatarPath(publicUrl, userId) {
  const marker = `/storage/v1/object/public/${AVATAR_BUCKET}/`;
  const index = String(publicUrl || "").indexOf(marker);
  if (index < 0) return null;
  const encodedPath = String(publicUrl).slice(index + marker.length).split("?")[0];
  let path = encodedPath;
  try { path = decodeURIComponent(encodedPath); } catch { /* keep the encoded storage path */ }
  return path.startsWith(`${userId}/`) ? path : null;
}

export async function uploadCurrentAdminAvatar(file) {
  const userId = await getCurrentAdminId();
  if (!file) throw new Error("Pilih foto terlebih dahulu.");
  const extensions = { "image/jpeg": "jpg", "image/png": "png" };
  const extension = extensions[file.type];
  if (!extension) throw new Error("Foto harus berformat JPG atau PNG.");
  if (file.size > 1024 * 1024) throw new Error("Ukuran foto maksimal 1 MB.");

  const { data: currentProfile, error: readError } = await supabase
    .from("profiles").select("avatar_url").eq("id", userId).eq("role", "admin").maybeSingle();
  if (readError) throw new Error(`Gagal membaca foto profil: ${readError.message}`);
  if (!currentProfile) throw new Error("Profil Admin tidak ditemukan.");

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
    .from("profiles").update({ avatar_url: avatarUrl }).eq("id", userId).eq("role", "admin").select("id").maybeSingle();
  if (profileError || !savedProfile) {
    await supabase.storage.from(AVATAR_BUCKET).remove([path]);
    throw new Error(profileError?.message || "Foto profil Admin gagal disimpan.");
  }

  const oldPath = getOwnedAvatarPath(currentProfile.avatar_url, userId);
  if (oldPath && oldPath !== path) {
    const { error: removeError } = await supabase.storage.from(AVATAR_BUCKET).remove([oldPath]);
    if (removeError) console.warn("Foto admin lama belum berhasil dihapus:", removeError);
  }
  return avatarUrl;
}

export async function saveCurrentAdminSettings(settings) {
  const userId = await getCurrentAdminId();
  const payload = {
    user_id: userId,
    weekly_report: Boolean(settings.weeklyReport),
    class_reminders: Boolean(settings.classReminders),
    workout_tips: Boolean(settings.workoutTips),
    account_alerts: Boolean(settings.accountAlerts),
    updated_at: new Date().toISOString(),
  };
  const { data, error } = await supabase.from("user_settings").upsert(payload, { onConflict: "user_id" }).select("weekly_report, class_reminders, workout_tips, account_alerts").single();
  if (error) throw new Error(`Gagal menyimpan preferensi: ${error.message}`);
  return {
    weeklyReport: data.weekly_report,
    classReminders: data.class_reminders,
    workoutTips: data.workout_tips,
    accountAlerts: data.account_alerts,
  };
}
