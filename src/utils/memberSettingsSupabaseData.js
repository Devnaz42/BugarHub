
import { supabase } from "../lib/supabaseClient";

// Kolom tabel user_settings
const SETTINGS_COLUMNS =
  "user_id, weekly_report, class_reminders, workout_tips, account_alerts, created_at, updated_at";

// Nilai default preferensi member
export const DEFAULT_MEMBER_SETTINGS = {
  weeklyReport: true,
  classReminders: true,
  workoutTips: false,
  accountAlerts: true,
};

// Mengambil user yang sedang login
async function getAuthenticatedUser() {
  const { data, error } = await supabase.auth.getUser();

  if (error) {
    throw new Error(
      `Gagal memeriksa sesi login: ${error.message}`
    );
  }

  if (!data.user) {
    throw new Error(
      "Sesi login tidak ditemukan. Silakan login kembali."
    );
  }

  return data.user;
}

// Mengubah data database menjadi format frontend
function mapSettings(row) {
  return {
    weeklyReport:
      row?.weekly_report ??
      DEFAULT_MEMBER_SETTINGS.weeklyReport,

    classReminders:
      row?.class_reminders ??
      DEFAULT_MEMBER_SETTINGS.classReminders,

    workoutTips:
      row?.workout_tips ??
      DEFAULT_MEMBER_SETTINGS.workoutTips,

    accountAlerts:
      row?.account_alerts ??
      DEFAULT_MEMBER_SETTINGS.accountAlerts,
  };
}

// Mengambil preferensi member
export async function fetchCurrentMemberSettings() {
  const user = await getAuthenticatedUser();

  const { data, error } = await supabase
    .from("user_settings")
    .select(SETTINGS_COLUMNS)
    .eq("user_id", user.id)
    .maybeSingle();

  if (error) {
    console.error("Settings fetch error:", error);

    throw new Error(
      `Gagal membaca preferensi: ${error.message}`
    );
  }

  // Jika belum pernah menyimpan preferensi,
  // tampilkan nilai default.
  return mapSettings(data);
}

// Menyimpan preferensi member
export async function saveCurrentMemberSettings(settings) {
  const user = await getAuthenticatedUser();

  const payload = {
    user_id: user.id,
    weekly_report: Boolean(settings.weeklyReport),
    class_reminders: Boolean(settings.classReminders),
    workout_tips: Boolean(settings.workoutTips),
    account_alerts: Boolean(settings.accountAlerts),
    updated_at: new Date().toISOString(),
  };

  const { data, error } = await supabase
    .from("user_settings")
    .upsert(payload, {
      onConflict: "user_id",
    })
    .select(SETTINGS_COLUMNS)
    .single();

  if (error) {
    console.error("Settings save error:", error);

    throw new Error(
      `Gagal menyimpan preferensi: ${error.message}`
    );
  }

  if (!data) {
    throw new Error(
      "Preferensi tidak berhasil disimpan. Periksa konfigurasi RLS user_settings."
    );
  }

  return mapSettings(data);
}