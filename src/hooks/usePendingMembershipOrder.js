import { useCallback, useEffect, useState } from "react";
import { readDemoMember } from "../utils/demoData";
import {
  createMembershipCheckoutDraft,
  MEMBERSHIP_UPDATED_EVENT,
  readMembershipCheckoutDraft,
  saveMembershipCheckoutDraft,
} from "../utils/membershipPurchaseData";
import {
  cancelMembershipOrder,
  fetchPendingMembershipOrder,
} from "../utils/membershipSupabaseData";

export function syncPendingOrderToDraft(member, pendingOrder) {
  const targetMember = member || readDemoMember();
  const existing = readMembershipCheckoutDraft(targetMember);

  const planId =
    pendingOrder.planId ||
    (existing?.supabaseOrderId === pendingOrder.id ? existing.planId : null);

  const tokenPackId =
    pendingOrder.tokenPackId ||
    (existing?.supabaseOrderId === pendingOrder.id ? existing.tokenPackId : null);

  const nextDraft = createMembershipCheckoutDraft(targetMember, {
    ...existing,
    planId,
    tokenPackId,
    purchaseType: planId ? "membership" : "tokens",
    paymentMethod: pendingOrder.paymentMethod,
    status: "payment_pending",
    supabaseOrderId: pendingOrder.id,
    supabaseOrderTotal: pendingOrder.total,
    supabaseOrderLabel: pendingOrder.itemLabel,
    receipt: null,
  });

  saveMembershipCheckoutDraft(targetMember, nextDraft);
  return pendingOrder.paymentRoute;
}

export function formatRemainingTime(milliseconds) {
  const totalSeconds = Math.max(0, Math.floor(milliseconds / 1000));
  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;
  return `${String(minutes).padStart(2, "0")}:${String(seconds).padStart(2, "0")}`;
}

export function usePendingMembershipOrder() {
  const [pendingOrder, setPendingOrder] = useState(null);
  const [now, setNow] = useState(0);
  const [isCancelling, setIsCancelling] = useState(false);
  const [cancelError, setCancelError] = useState("");

  const refreshPendingOrder = useCallback(async () => {
    try {
      const result = await fetchPendingMembershipOrder();
      setPendingOrder(result);
      setNow(Date.now());
      setCancelError("");
    } catch {
      setPendingOrder(null);
    }
  }, []);

  useEffect(() => {
    let isMounted = true;

    async function load() {
      try {
        const result = await fetchPendingMembershipOrder();
        if (isMounted) {
          setPendingOrder(result);
          setNow(Date.now());
        }
      } catch {
        if (isMounted) {
          setPendingOrder(null);
        }
      }
    }

    load();

    const handleVisibility = () => {
      if (document.visibilityState === "visible") {
        load();
      }
    };

    window.addEventListener(MEMBERSHIP_UPDATED_EVENT, load);
    window.addEventListener("focus", load);
    window.addEventListener("storage", load);
    document.addEventListener("visibilitychange", handleVisibility);

    return () => {
      isMounted = false;
      window.removeEventListener(MEMBERSHIP_UPDATED_EVENT, load);
      window.removeEventListener("focus", load);
      window.removeEventListener("storage", load);
      document.removeEventListener("visibilitychange", handleVisibility);
    };
  }, []);

  useEffect(() => {
    if (!pendingOrder?.expiresAt) return undefined;

    const timer = window.setInterval(() => {
      const currentNow = Date.now();
      setNow(currentNow);

      const expiresAtMs = Date.parse(pendingOrder.expiresAt);
      if (Number.isFinite(expiresAtMs) && expiresAtMs <= currentNow) {
        setPendingOrder(null);
      }
    }, 1000);

    return () => window.clearInterval(timer);
  }, [pendingOrder]);

  const remainingMs =
    pendingOrder?.expiresAt && now > 0
      ? Math.max(0, Date.parse(pendingOrder.expiresAt) - now)
      : null;

  const cancelPending = useCallback(async () => {
    if (!pendingOrder?.id || isCancelling) return false;

    setIsCancelling(true);
    setCancelError("");

    try {
      await cancelMembershipOrder(pendingOrder.id);
      setPendingOrder(null);
      return true;
    } catch (error) {
      setCancelError(error.message || "Gagal membatalkan pesanan tertunda.");
      return false;
    } finally {
      setIsCancelling(false);
    }
  }, [pendingOrder, isCancelling]);

  return {
    pendingOrder,
    remainingMs,
    isCancelling,
    cancelError,
    refreshPendingOrder,
    cancelPending,
  };
}
