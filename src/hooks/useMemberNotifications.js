import { useCallback, useEffect, useMemo, useState } from "react";
import {
  buildMemberNotifications,
  fetchMemberNotificationContext,
  MEMBER_SCHEDULE_UPDATED_EVENT,
  MEMBER_SETTINGS_UPDATED_EVENT,
  readDismissedNotificationIds,
  saveDismissedNotificationIds,
} from "../utils/memberNotificationData";
import { MEMBERSHIP_UPDATED_EVENT } from "../utils/membershipPurchaseData";
import { MEMBER_PT_ENTITLEMENT_UPDATED_EVENT } from "../utils/ptBookingData";
import { DEFAULT_MEMBER_SETTINGS } from "../utils/memberSettingsSupabaseData";

const CLOCK_TICK_MS = 30000;

export function useMemberNotifications({ pendingOrder = null } = {}) {
  const [context, setContext] = useState({
    userId: null,
    settings: { ...DEFAULT_MEMBER_SETTINGS },
    reservations: [],
    publishedClasses: [],
    ptBookings: [],
    membershipData: null,
  });
  const [readIds, setReadIds] = useState(() => new Set());
  const [now, setNow] = useState(() => Date.now());
  const [isLoading, setIsLoading] = useState(true);

  const refresh = useCallback(async () => {
    try {
      const nextContext = await fetchMemberNotificationContext();
      setContext(nextContext);
      setNow(Date.now());
      if (nextContext.userId) {
        setReadIds(readDismissedNotificationIds(nextContext.userId));
      }
    } catch (error) {
      console.error("Gagal memuat notifikasi member:", error);
    } finally {
      setIsLoading(false);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function loadInitial() {
      try {
        const nextContext = await fetchMemberNotificationContext();
        if (!isMounted) return;
        setContext(nextContext);
        setNow(Date.now());
        if (nextContext.userId) {
          setReadIds(readDismissedNotificationIds(nextContext.userId));
        }
      } catch (error) {
        console.error("Gagal memuat notifikasi awal member:", error);
      } finally {
        if (isMounted) setIsLoading(false);
      }
    }

    // Tunda fetch awal lonceng notifikasi sedikit agar konten utama halaman (misal status membership Dashboard) diproses lebih dulu.
    const initialTimer = window.setTimeout(() => {
      void loadInitial();
    }, 250);

    const handleSettingsUpdated = (event) => {
      if (event.detail) {
        setContext((prev) => ({ ...prev, settings: event.detail }));
        setNow(Date.now());
      } else {
        void loadInitial();
      }
    };

    const handleRefreshEvent = () => {
      void loadInitial();
    };

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        setNow(Date.now());
        void loadInitial();
      }
    };

    window.addEventListener(MEMBER_SETTINGS_UPDATED_EVENT, handleSettingsUpdated);
    window.addEventListener(MEMBER_SCHEDULE_UPDATED_EVENT, handleRefreshEvent);
    window.addEventListener(MEMBERSHIP_UPDATED_EVENT, handleRefreshEvent);
    window.addEventListener(
      MEMBER_PT_ENTITLEMENT_UPDATED_EVENT,
      handleRefreshEvent
    );
    window.addEventListener("focus", handleRefreshEvent);
    window.addEventListener("storage", handleRefreshEvent);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      isMounted = false;
      window.clearTimeout(initialTimer);
      window.removeEventListener(
        MEMBER_SETTINGS_UPDATED_EVENT,
        handleSettingsUpdated
      );
      window.removeEventListener(
        MEMBER_SCHEDULE_UPDATED_EVENT,
        handleRefreshEvent
      );
      window.removeEventListener(MEMBERSHIP_UPDATED_EVENT, handleRefreshEvent);
      window.removeEventListener(
        MEMBER_PT_ENTITLEMENT_UPDATED_EVENT,
        handleRefreshEvent
      );
      window.removeEventListener("focus", handleRefreshEvent);
      window.removeEventListener("storage", handleRefreshEvent);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  // Perbarui waktu setiap 30 detik agar pengingat H-1 jam muncul otomatis saat memasuki 60 menit sebelum kelas.
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, CLOCK_TICK_MS);

    return () => window.clearInterval(timer);
  }, []);

  const notifications = useMemo(() => {
    const built = buildMemberNotifications({
      settings: context.settings,
      reservations: context.reservations,
      publishedClasses: context.publishedClasses,
      ptBookings: context.ptBookings,
      membershipData: context.membershipData,
      pendingOrder,
      now,
    });

    return built.map((item) => ({
      ...item,
      isRead: readIds.has(item.id),
    }));
  }, [context, pendingOrder, now, readIds]);

  const unreadCount = useMemo(
    () => notifications.filter((item) => !item.isRead).length,
    [notifications]
  );

  const urgentUnreadCount = useMemo(
    () => notifications.filter((item) => !item.isRead && item.urgent).length,
    [notifications]
  );

  const allPreferencesDisabled = useMemo(() => {
    const s = context.settings || DEFAULT_MEMBER_SETTINGS;
    return (
      !s.weeklyReport &&
      !s.classReminders &&
      !s.workoutTips &&
      !s.accountAlerts
    );
  }, [context.settings]);

  const markAsRead = useCallback(
    (notificationId) => {
      if (!notificationId) return;
      setReadIds((prev) => {
        if (prev.has(notificationId)) return prev;
        const next = new Set(prev);
        next.add(notificationId);
        saveDismissedNotificationIds(context.userId, next);
        return next;
      });
    },
    [context.userId]
  );

  const markAllAsRead = useCallback(() => {
    setReadIds((prev) => {
      const next = new Set(prev);
      for (const item of notifications) {
        next.add(item.id);
      }
      saveDismissedNotificationIds(context.userId, next);
      return next;
    });
  }, [context.userId, notifications]);

  return {
    notifications,
    unreadCount,
    urgentUnreadCount,
    settings: context.settings,
    allPreferencesDisabled,
    isLoading,
    markAsRead,
    markAllAsRead,
    refresh,
  };
}
