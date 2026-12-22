export const ADMIN_SESSION_KEY = "bugarhub-admin-demo";
export const TRAINER_SESSION_KEY = "bugarhub-trainer-demo";
export const TRAINER_SESSION_EVENT = "bugarhub:trainer-session-updated";

function parseSession(raw, role) {
  if (!raw) return null;
  try {
    const value = JSON.parse(raw);
    if (!value || typeof value !== "object") return null;
    return { ...value, role };
  } catch {
    return null;
  }
}

function readRawSession(key) {
  return sessionStorage.getItem(key) || localStorage.getItem(key);
}

/** Reads the current staff session. The frontend metadata cache is verified against Supabase Auth. */
export function getStaffSession() {
  const trainer = parseSession(readRawSession(TRAINER_SESSION_KEY), "trainer");
  if (trainer) return trainer;

  const admin = parseSession(readRawSession(ADMIN_SESSION_KEY), "admin");
  if (admin) return admin;

  return null;
}

export function setStaffSession(role, session, options = {}) {
  const key = role === "trainer" ? TRAINER_SESSION_KEY : ADMIN_SESSION_KEY;
  const wasRemembered = Boolean(localStorage.getItem(ADMIN_SESSION_KEY) || localStorage.getItem(TRAINER_SESSION_KEY));
  const remember = options.remember !== undefined ? Boolean(options.remember) : wasRemembered;
  clearStaffSessions();
  const storage = remember ? localStorage : sessionStorage;
  storage.setItem(key, JSON.stringify({ ...session, role }));
}

/**
 * Menyimpan profil Trainer yang berlaku (dibaca dari database) ke sesi Trainer
 * agar halaman yang memakai getStaffSession() menampilkan data terbaru.
 * Mengembalikan sesi terbaru, atau null bila tidak ada sesi Trainer.
 */
export function updateTrainerSessionProfile(profile) {
  const usesLocal = Boolean(localStorage.getItem(TRAINER_SESSION_KEY));
  const storage = usesLocal ? localStorage : sessionStorage;
  const current = parseSession(storage.getItem(TRAINER_SESSION_KEY), "trainer");
  if (!current || !profile || typeof profile !== "object") return current;
  const next = {
    ...current,
    name: profile.name || current.name,
    email: profile.email || current.email,
    phone: profile.phone ?? current.phone ?? "",
    bio: profile.bio ?? current.bio ?? "",
    avatar: profile.avatar ?? current.avatar ?? "",
    specialties: Array.isArray(profile.specialties) && profile.specialties.length ? profile.specialties : (current.specialties || []),
  };
  const changed = JSON.stringify(next) !== JSON.stringify(current);
  storage.setItem(TRAINER_SESSION_KEY, JSON.stringify(next));
  if (changed) window.dispatchEvent(new CustomEvent(TRAINER_SESSION_EVENT));
  return next;
}

export function clearStaffSessions() {
  sessionStorage.removeItem(ADMIN_SESSION_KEY);
  sessionStorage.removeItem(TRAINER_SESSION_KEY);
  localStorage.removeItem(ADMIN_SESSION_KEY);
  localStorage.removeItem(TRAINER_SESSION_KEY);
}
