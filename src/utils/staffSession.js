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

/** Reads the current staff session. The frontend demo session is not production authentication. */
export function getStaffSession() {
  const trainer = parseSession(sessionStorage.getItem(TRAINER_SESSION_KEY), "trainer");
  if (trainer) return trainer;

  const admin = parseSession(sessionStorage.getItem(ADMIN_SESSION_KEY), "admin");
  if (admin) return admin;

  return null;
}

export function setStaffSession(role, session) {
  clearStaffSessions();
  const key = role === "trainer" ? TRAINER_SESSION_KEY : ADMIN_SESSION_KEY;
  sessionStorage.setItem(key, JSON.stringify({ ...session, role }));
}

/**
 * Menyimpan profil Trainer yang berlaku (dibaca dari database) ke sesi Trainer
 * agar halaman yang memakai getStaffSession() menampilkan data terbaru.
 * Mengembalikan sesi terbaru, atau null bila tidak ada sesi Trainer.
 */
export function updateTrainerSessionProfile(profile) {
  const current = parseSession(sessionStorage.getItem(TRAINER_SESSION_KEY), "trainer");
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
  sessionStorage.setItem(TRAINER_SESSION_KEY, JSON.stringify(next));
  if (changed) window.dispatchEvent(new CustomEvent(TRAINER_SESSION_EVENT));
  return next;
}

export function clearStaffSessions() {
  sessionStorage.removeItem(ADMIN_SESSION_KEY);
  sessionStorage.removeItem(TRAINER_SESSION_KEY);
}
