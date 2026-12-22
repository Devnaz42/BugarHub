import { apiGetMe, getAccessToken, getStoredAuthUser } from "../lib/apiClient";
import {
  fetchMemberClassReservations,
  fetchPublishedClasses,
} from "./classSupabaseData";
import { fetchMemberPTBookings } from "./jadwalSayaSupabaseData";
import { fetchMemberMembershipData } from "./membershipSupabaseData";
import {
  DEFAULT_MEMBER_SETTINGS,
  fetchCurrentMemberSettings,
} from "./memberSettingsSupabaseData";

export const MEMBER_SETTINGS_UPDATED_EVENT = "bugarhub-member-settings-updated";
export const MEMBER_SCHEDULE_UPDATED_EVENT = "bugarhub-member-schedule-updated";

const READ_STORAGE_PREFIX = "bugarhub-member-notifications-read-v1:";
const ONE_HOUR_MINUTES = 60;

const WORKOUT_TIPS = [
  {
    title: "Pemanasan dinamis 5–10 menit",
    message:
      "Lakukan pemanasan ringan sebelum kelas dimulai untuk meningkatkan mobilitas sendi dan mengurangi risiko cedera.",
  },
  {
    title: "Jaga hidrasi sebelum dan sesudah latihan",
    message:
      "Minum air putih secara bertahap sebelum sesi agar energi dan fokus tetap stabil sepanjang kelas.",
  },
  {
    title: "Utamakan teknik sebelum intensitas",
    message:
      "Gerakan yang terkontrol memberikan hasil latihan lebih efektif dan aman dibandingkan terburu-buru.",
  },
  {
    title: "Beri waktu pemulihan yang cukup",
    message:
      "Tidur berkualitas dan peregangan setelah latihan membantu otot pulih lebih cepat untuk sesi berikutnya.",
  },
  {
    title: "Konsistensi lebih penting dari durasi",
    message:
      "Menjaga jadwal 2–3 kelas per minggu jauh lebih berdampak dibanding latihan berat sesekali.",
  },
];

export function dispatchMemberSettingsUpdated(settings) {
  if (typeof window === "undefined") return;
  window.dispatchEvent(
    new CustomEvent(MEMBER_SETTINGS_UPDATED_EVENT, { detail: settings || null })
  );
}

export function dispatchMemberScheduleUpdated() {
  if (typeof window === "undefined") return;
  window.dispatchEvent(new Event(MEMBER_SCHEDULE_UPDATED_EVENT));
}

export function readDismissedNotificationIds(userId) {
  if (typeof window === "undefined" || !userId) return new Set();
  try {
    const raw = window.localStorage.getItem(`${READ_STORAGE_PREFIX}${userId}`);
    if (!raw) return new Set();
    const parsed = JSON.parse(raw);
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return new Set();
  }
}

export function saveDismissedNotificationIds(userId, idSet) {
  if (typeof window === "undefined" || !userId) return;
  try {
    const list = Array.from(idSet).slice(-200);
    window.localStorage.setItem(
      `${READ_STORAGE_PREFIX}${userId}`,
      JSON.stringify(list)
    );
  } catch {
    // Abaikan jika penyimpanan lokal tidak tersedia.
  }
}

export function parseLocalScheduleDateTime(dateISO, timeValue) {
  if (!dateISO || !timeValue) return null;
  const dateParts = String(dateISO).split("-").map(Number);
  const timeParts = String(timeValue).slice(0, 5).split(":").map(Number);

  if (
    dateParts.length !== 3 ||
    timeParts.length < 2 ||
    dateParts.some(Number.isNaN) ||
    timeParts.some(Number.isNaN)
  ) {
    return null;
  }

  const [year, month, day] = dateParts;
  const [hour, minute] = timeParts;
  return new Date(year, month - 1, day, hour, minute, 0, 0);
}

function getLocalDateISO(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function formatShortDate(dateISO, nowDate) {
  const todayISO = getLocalDateISO(nowDate);
  const tomorrow = new Date(nowDate);
  tomorrow.setDate(tomorrow.getDate() + 1);
  const tomorrowISO = getLocalDateISO(tomorrow);

  if (dateISO === todayISO) return "Hari ini";
  if (dateISO === tomorrowISO) return "Besok";

  const parsed = new Date(`${dateISO}T12:00:00`);
  if (Number.isNaN(parsed.getTime())) return dateISO;

  return new Intl.DateTimeFormat("id-ID", {
    weekday: "short",
    day: "numeric",
    month: "short",
  }).format(parsed);
}

function formatExpiryDate(value) {
  if (!value) return "";
  const parsed = new Date(value);
  if (Number.isNaN(parsed.getTime())) return "";
  return new Intl.DateTimeFormat("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  }).format(parsed);
}

function getCurrentWeekBounds(nowDate) {
  const start = new Date(nowDate);
  const dayOfWeek = start.getDay();
  const diffToMonday = dayOfWeek === 0 ? -6 : 1 - dayOfWeek;
  start.setDate(start.getDate() + diffToMonday);
  start.setHours(0, 0, 0, 0);

  const end = new Date(start);
  end.setDate(start.getDate() + 6);
  end.setHours(23, 59, 59, 999);

  return {
    startISO: getLocalDateISO(start),
    endISO: getLocalDateISO(end),
    weekKey: getLocalDateISO(start),
  };
}

function getDayOfYear(date) {
  const start = new Date(date.getFullYear(), 0, 0);
  const diff = date.getTime() - start.getTime();
  return Math.floor(diff / 86400000);
}

export async function fetchMemberNotificationContext() {
  if (!getAccessToken()) {
    return {
      userId: null,
      settings: { ...DEFAULT_MEMBER_SETTINGS },
      reservations: [],
      publishedClasses: [],
      ptBookings: [],
      membershipData: null,
    };
  }

  let userId = getStoredAuthUser()?.id || null;
  if (!userId) {
    try {
      const me = await apiGetMe();
      userId = me?.id || null;
    } catch {
      userId = null;
    }
  }

  if (!userId) {
    return {
      userId: null,
      settings: { ...DEFAULT_MEMBER_SETTINGS },
      reservations: [],
      publishedClasses: [],
      ptBookings: [],
      membershipData: null,
    };
  }

  const [
    settingsResult,
    reservationsResult,
    classesResult,
    ptBookingsResult,
    membershipResult,
  ] = await Promise.allSettled([
    fetchCurrentMemberSettings(),
    fetchMemberClassReservations(),
    fetchPublishedClasses(),
    fetchMemberPTBookings(),
    fetchMemberMembershipData(),
  ]);

  return {
    userId,
    settings:
      settingsResult.status === "fulfilled"
        ? settingsResult.value
        : { ...DEFAULT_MEMBER_SETTINGS },
    reservations:
      reservationsResult.status === "fulfilled"
        ? reservationsResult.value
        : [],
    publishedClasses:
      classesResult.status === "fulfilled" ? classesResult.value : [],
    ptBookings:
      ptBookingsResult.status === "fulfilled" ? ptBookingsResult.value : [],
    membershipData:
      membershipResult.status === "fulfilled" ? membershipResult.value : null,
  };
}

export function buildMemberNotifications({
  settings = DEFAULT_MEMBER_SETTINGS,
  reservations = [],
  publishedClasses = [],
  ptBookings = [],
  membershipData = null,
  pendingOrder = null,
  now = Date.now(),
}) {
  const nowDate = new Date(now);
  const items = [];
  const classMap = new Map(
    (publishedClasses || []).map((item) => [String(item.id), item])
  );

  // 1. Pengingat jadwal kelas (dan sesi PT aktif) — termasuk notifikasi otomatis H-1 jam
  if (settings.classReminders) {
    const activeReservations = (reservations || []).filter(
      (reservation) => reservation.status === "joined"
    );

    for (const reservation of activeReservations) {
      const classItem = classMap.get(String(reservation.class_id));
      if (!classItem?.date || !classItem?.startTime) continue;

      const startAt = parseLocalScheduleDateTime(
        classItem.date,
        classItem.startTime
      );
      if (!startAt) continue;

      const endAt =
        parseLocalScheduleDateTime(classItem.date, classItem.endTime) ||
        new Date(startAt.getTime() + 60 * 60 * 1000);

      if (endAt.getTime() <= now) continue;

      const diffMinutes = Math.ceil((startAt.getTime() - now) / 60000);
      const roomLabel = classItem.room || "Gym BugarHub";
      const coachLabel = classItem.trainerName
        ? `Coach ${classItem.trainerName}`
        : "Trainer BugarHub";

      if (diffMinutes <= 0) {
        items.push({
          id: `class-live-${reservation.id}`,
          category: "classReminders",
          icon: "calendar",
          urgent: true,
          priority: 0,
          sortTime: startAt.getTime(),
          badge: "Sedang Berlangsung",
          badgeTone: "active",
          title: `Kelas ${classItem.title} sedang berlangsung`,
          message: `${classItem.startTime}–${classItem.endTime || ""} · ${roomLabel} bersama ${coachLabel}.`,
          meta: "Pengingat Kelas",
          to: "/jadwal-saya",
        });
      } else if (diffMinutes <= ONE_HOUR_MINUTES) {
        items.push({
          id: `class-h1-${reservation.id}`,
          category: "classReminders",
          icon: "clock",
          urgent: true,
          priority: 1,
          sortTime: startAt.getTime(),
          badge: `H-1 Jam · ${diffMinutes} mnt lagi`,
          badgeTone: "active",
          title: `Sebentar lagi: ${classItem.title}`,
          message: `Dimulai pukul ${classItem.startTime} di ${roomLabel} bersama ${coachLabel}. Siapkan perlengkapan latihanmu!`,
          meta: "Pengingat H-1 Jam",
          to: "/jadwal-saya",
        });
      } else {
        const dateLabel = formatShortDate(classItem.date, nowDate);
        items.push({
          id: `class-upcoming-${reservation.id}`,
          category: "classReminders",
          icon: "calendar",
          urgent: false,
          priority: 3,
          sortTime: startAt.getTime(),
          badge: `${dateLabel} · ${classItem.startTime}`,
          badgeTone: "muted",
          title: `Kelas diikuti: ${classItem.title}`,
          message: `${roomLabel} · ${coachLabel}. Notifikasi pengingat H-1 jam aktif otomatis sebelum kelas dimulai.`,
          meta: "Pengingat Kelas",
          to: "/jadwal-saya",
        });
      }
    }

    // Pengingat H-1 jam untuk sesi Personal Trainer yang terkonfirmasi
    const activePTBookings = (ptBookings || []).filter(
      (booking) => booking.status === "confirmed"
    );

    for (const booking of activePTBookings) {
      const startAt = parseLocalScheduleDateTime(
        booking.date,
        booking.startTime
      );
      if (!startAt) continue;

      const endAt =
        parseLocalScheduleDateTime(booking.date, booking.endTime) ||
        new Date(startAt.getTime() + 60 * 60 * 1000);

      if (endAt.getTime() <= now) continue;

      const diffMinutes = Math.ceil((startAt.getTime() - now) / 60000);
      if (diffMinutes <= 0) {
        items.push({
          id: `pt-live-${booking.id}`,
          category: "classReminders",
          icon: "bolt",
          urgent: true,
          priority: 0,
          sortTime: startAt.getTime(),
          badge: "Sesi PT Berlangsung",
          badgeTone: "active",
          title: `Sesi PT bersama ${booking.trainerName}`,
          message: `${booking.startTime}–${booking.endTime} · ${booking.room}.`,
          meta: "Pengingat Sesi PT",
          to: "/jadwal-saya",
        });
      } else if (diffMinutes <= ONE_HOUR_MINUTES) {
        items.push({
          id: `pt-h1-${booking.id}`,
          category: "classReminders",
          icon: "clock",
          urgent: true,
          priority: 1,
          sortTime: startAt.getTime(),
          badge: `H-1 Jam · ${diffMinutes} mnt lagi`,
          badgeTone: "active",
          title: `Sesi PT bersama ${booking.trainerName}`,
          message: `Mulai pukul ${booking.startTime} di ${booking.room}.`,
          meta: "Pengingat H-1 Jam",
          to: "/jadwal-saya",
        });
      }
    }
  }

  // 2. Pemberitahuan akun & membership
  if (settings.accountAlerts) {
    if (pendingOrder?.id) {
      items.push({
        id: `account-pending-order-${pendingOrder.id}`,
        category: "accountAlerts",
        icon: "alert",
        urgent: true,
        priority: 1,
        sortTime: now,
        badge: "Pembayaran Tertunda",
        badgeTone: "active",
        title: "Selesaikan pembayaran transaksimu",
        message: `${pendingOrder.itemLabel || "Paket Membership"} masih menunggu pembayaran sebelum batas waktu berakhir.`,
        meta: "Pemberitahuan Akun",
        to: pendingOrder.paymentRoute || "/membership",
        pendingOrder,
      });
    }

    if (
      membershipData?.membershipStatus === "active" &&
      membershipData?.activeMembership?.expiresAt
    ) {
      const expiresAtMs = Date.parse(membershipData.activeMembership.expiresAt);
      if (Number.isFinite(expiresAtMs) && expiresAtMs > now) {
        const daysLeft = Math.ceil((expiresAtMs - now) / 86400000);
        if (daysLeft <= 7) {
          const expiryLabel = formatExpiryDate(
            membershipData.activeMembership.expiresAt
          );
          items.push({
            id: `account-membership-expiring-${membershipData.activeMembership.id || expiryLabel}`,
            category: "accountAlerts",
            icon: "shield",
            urgent: daysLeft <= 2,
            priority: 2,
            sortTime: expiresAtMs,
            badge:
              daysLeft <= 1
                ? "Berakhir Hari Ini"
                : `Berakhir ${daysLeft} hari lagi`,
            badgeTone: daysLeft <= 2 ? "active" : "brand",
            title: "Masa aktif membership segera berakhir",
            message: `${membershipData.activeMembership.planName || "Membership"} aktif sampai ${expiryLabel}. Perpanjang agar akses kelas tetap lancar.`,
            meta: "Pemberitahuan Akun",
            to: "/membership",
          });
        }
      }
    } else if (membershipData?.membershipStatus === "inactive") {
      items.push({
        id: "account-membership-inactive",
        category: "accountAlerts",
        icon: "shield",
        urgent: false,
        priority: 4,
        sortTime: now + 86400000 * 30,
        badge: "Membership Nonaktif",
        badgeTone: "muted",
        title: "Aktifkan paket membership BugarHub",
        message:
          "Membership akunmu belum aktif. Pilih paket untuk mulai memesan kelas grup dan sesi Personal Trainer.",
        meta: "Pemberitahuan Akun",
        to: "/membership",
      });
    }
  }

  // 3. Laporan mingguan
  if (settings.weeklyReport) {
    const { startISO, endISO, weekKey } = getCurrentWeekBounds(nowDate);

    const weeklyClassCount = (reservations || []).filter((reservation) => {
      if (reservation.status !== "joined") return false;
      const classItem = classMap.get(String(reservation.class_id));
      return (
        classItem?.date &&
        classItem.date >= startISO &&
        classItem.date <= endISO
      );
    }).length;

    const weeklyPTCount = (ptBookings || []).filter(
      (booking) =>
        (booking.status === "confirmed" || booking.status === "completed") &&
        booking.date &&
        booking.date >= startISO &&
        booking.date <= endISO
    ).length;

    const ptCredits = Number(membershipData?.ptCredits || 0);

    items.push({
      id: `weekly-report-${weekKey}-${weeklyClassCount}-${weeklyPTCount}`,
      category: "weeklyReport",
      icon: "activity",
      urgent: false,
      priority: 5,
      sortTime: now + 86400000 * 60,
      badge: "Laporan Mingguan",
      badgeTone: "muted",
      title: "Ringkasan jadwal minggu ini",
      message: `Kamu memiliki ${weeklyClassCount} kelas dan ${weeklyPTCount} sesi PT minggu ini. Sisa saldo: ${ptCredits} Token PT.`,
      meta: "Laporan Mingguan",
      to: "/jadwal-saya",
    });
  }

  // 4. Tips dan panduan latihan
  if (settings.workoutTips) {
    const todayISO = getLocalDateISO(nowDate);
    const tip = WORKOUT_TIPS[getDayOfYear(nowDate) % WORKOUT_TIPS.length];

    items.push({
      id: `workout-tip-${todayISO}`,
      category: "workoutTips",
      icon: "bell",
      urgent: false,
      priority: 6,
      sortTime: now + 86400000 * 90,
      badge: "Tips Latihan",
      badgeTone: "muted",
      title: tip.title,
      message: tip.message,
      meta: "Panduan Latihan",
      to: "/jadwal",
    });
  }

  return items.sort((a, b) => {
    if (a.priority !== b.priority) return a.priority - b.priority;
    return a.sortTime - b.sortTime;
  });
}
