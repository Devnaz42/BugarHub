import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { rupiah } from "../utils/membershipPurchaseData";
import {
  formatRemainingTime,
  syncPendingOrderToDraft,
  usePendingMembershipOrder,
} from "../hooks/usePendingMembershipOrder";
import ConfirmModal from "./ConfirmModal";

export default function PendingPaymentNotice({
  member,
  variant = "banner",
  className = "",
  onNavigate,
}) {
  const navigate = useNavigate();
  const [showCancelModal, setShowCancelModal] = useState(false);
  const {
    pendingOrder,
    remainingMs,
    isCancelling,
    cancelError,
    cancelPending,
  } = usePendingMembershipOrder();

  if (!pendingOrder) {
    return null;
  }

  function handleResume() {
    const route = syncPendingOrderToDraft(member, pendingOrder);
    onNavigate?.();
    navigate(route);
  }

  async function confirmCancelPending() {
    await cancelPending();
    setShowCancelModal(false);
  }

  const methodLabel =
    pendingOrder.paymentMethod === "QRIS"
      ? "QRIS"
      : "Virtual Account & E-Wallet";

  if (variant === "compact") {
    return (
      <div
        role="status"
        className={`rounded-2xl bg-[#f5f6f8] p-3.5 ${className}`}
      >
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-white text-[#ff6b00] shadow-xs">
            <svg
              viewBox="0 0 24 24"
              className="h-3.5 w-3.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3.5 2" />
            </svg>
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-bold text-[#191c1e]">
              Pembayaran tertunda
            </p>
            <p className="mt-0.5 truncate text-[11px] font-medium text-[#697077]">
              {pendingOrder.itemLabel} · {rupiah(pendingOrder.total)}
            </p>
            {remainingMs !== null && (
              <p className="mt-0.5 text-[11px] font-semibold tabular-nums text-[#525860]">
                Sisa waktu {formatRemainingTime(remainingMs)}
              </p>
            )}
            <button
              type="button"
              onClick={handleResume}
              className="mt-2.5 inline-flex items-center gap-1 rounded-full bg-[#191c1e] px-3 py-1.5 text-[11px] font-semibold text-white transition hover:bg-[#2c3135]"
            >
              Lanjutkan Pembayaran →
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <section
      role="status"
      aria-label="Notifikasi pembayaran tertunda"
      className={`rounded-2xl border border-[#eceeef] bg-white p-4 shadow-[0_2px_10px_rgba(16,24,40,0.03)] sm:px-6 sm:py-5 ${className}`}
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3.5">
          <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#f4f5f7] text-[#ff6b00]">
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 7v5l3.5 2" />
            </svg>
          </span>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[#ff6b00] px-2.5 py-0.5 text-xs font-semibold text-white shadow-[0_2px_8px_rgba(255,107,0,0.25)]">
                Pembayaran Tertunda
              </span>
              {remainingMs !== null && (
                <span className="rounded-full bg-[#f3f4f6] px-2.5 py-0.5 text-xs font-semibold tabular-nums text-[#191c1e]">
                  Sisa {formatRemainingTime(remainingMs)}
                </span>
              )}
            </div>

            <h2 className="mt-1.5 text-base font-bold text-[#191c1e] sm:text-lg">
              Ada transaksi yang belum diselesaikan
            </h2>

            <p className="mt-0.5 text-sm text-[#697077]">
              <span className="font-semibold text-[#191c1e]">{pendingOrder.itemLabel}</span>
              {" · "}
              {methodLabel}
              {" · "}
              <span className="font-bold text-[#191c1e]">
                {rupiah(pendingOrder.total)}
              </span>
            </p>

            {cancelError && (
              <p role="alert" className="mt-2 text-xs font-semibold text-red-600">
                {cancelError}
              </p>
            )}
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 sm:shrink-0">
          <button
            type="button"
            onClick={() => setShowCancelModal(true)}
            disabled={isCancelling}
            className="min-h-10 rounded-full bg-[#f4f5f7] px-4 py-2 text-xs font-semibold text-[#525860] transition hover:bg-[#e7e9ec] hover:text-[#191c1e] disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
          >
            {isCancelling ? "Membatalkan..." : "Batalkan"}
          </button>

          <button
            type="button"
            onClick={handleResume}
            className="inline-flex min-h-10 items-center gap-2 rounded-full bg-[#191c1e] px-5 py-2 text-xs font-semibold text-white transition hover:bg-[#2c3135] sm:text-sm"
          >
            Lanjutkan Pembayaran
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>

      <ConfirmModal
        open={showCancelModal}
        title="Batalkan Pesanan Tertunda?"
        description="Transaksi yang sedang menunggu pembayaran akan dibatalkan di Midtrans dan BugarHub."
        confirmLabel="Ya, Batalkan"
        cancelLabel="Kembali"
        tone="danger"
        isLoading={isCancelling}
        onConfirm={confirmCancelPending}
        onCancel={() => setShowCancelModal(false)}
      />
    </section>
  );
}
