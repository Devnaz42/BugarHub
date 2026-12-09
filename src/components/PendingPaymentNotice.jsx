import { useNavigate } from "react-router-dom";
import { rupiah } from "../utils/membershipPurchaseData";
import {
  formatRemainingTime,
  syncPendingOrderToDraft,
  usePendingMembershipOrder,
} from "../hooks/usePendingMembershipOrder";

export default function PendingPaymentNotice({
  member,
  variant = "banner",
  className = "",
  onNavigate,
}) {
  const navigate = useNavigate();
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

  async function handleCancel() {
    const confirmed = window.confirm(
      "Batalkan pesanan yang sedang tertunda ini?"
    );
    if (!confirmed) return;
    await cancelPending();
  }

  const methodLabel =
    pendingOrder.paymentMethod === "QRIS"
      ? "QRIS"
      : "Virtual Account & E-Wallet";

  if (variant === "compact") {
    return (
      <div
        role="status"
        className={`rounded-xl border border-[#ffd2b0] bg-[#fff7f0] p-3 ${className}`}
      >
        <div className="flex items-start gap-2.5">
          <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-[#ff6b00] text-xs font-black text-white">
            !
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-xs font-extrabold text-[#9a3412]">
              Ada Pembayaran Tertunda
            </p>
            <p className="mt-0.5 truncate text-[11px] font-medium text-[#7c461f]">
              {pendingOrder.itemLabel} · {rupiah(pendingOrder.total)}
            </p>
            {remainingMs !== null && (
              <p className="mt-0.5 text-[11px] font-bold tabular-nums text-[#f56600]">
                Sisa waktu {formatRemainingTime(remainingMs)}
              </p>
            )}
            <button
              type="button"
              onClick={handleResume}
              className="mt-2 inline-flex items-center gap-1 rounded-full bg-[#ff6b00] px-3 py-1.5 text-[11px] font-extrabold text-white transition hover:bg-[#e85c00]"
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
      className={`rounded-2xl border border-[#f5b98e] bg-[#fff7f0] p-4 shadow-sm sm:px-6 sm:py-5 ${className}`}
    >
      <div className="flex flex-col gap-4 lg:flex-row lg:items-center lg:justify-between">
        <div className="flex items-start gap-3.5">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#ff6b00] text-white shadow-sm">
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
              <path d="M12 7v5l3 2" />
            </svg>
          </span>

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="rounded-full bg-[#ff6b00]/15 px-2.5 py-0.5 text-[11px] font-extrabold uppercase tracking-wide text-[#d45300]">
                Pembayaran Tertunda
              </span>
              {remainingMs !== null && (
                <span className="rounded-full bg-white px-2.5 py-0.5 text-xs font-extrabold tabular-nums text-[#f56600] ring-1 ring-[#ffd6b8]">
                  Sisa {formatRemainingTime(remainingMs)}
                </span>
              )}
            </div>

            <h2 className="mt-1.5 text-base font-extrabold text-[#1f2937] sm:text-lg">
              Ada transaksi yang belum diselesaikan
            </h2>

            <p className="mt-1 text-sm text-[#784826]">
              <span className="font-bold">{pendingOrder.itemLabel}</span>
              {" · "}
              {methodLabel}
              {" · "}
              <span className="font-extrabold text-[#d45300]">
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
            onClick={handleCancel}
            disabled={isCancelling}
            className="min-h-11 rounded-full border border-[#f2c4a2] bg-white px-4 py-2.5 text-xs font-bold text-[#9a3412] transition hover:bg-[#fff0e5] disabled:cursor-not-allowed disabled:opacity-60 sm:text-sm"
          >
            {isCancelling ? "Membatalkan..." : "Batalkan"}
          </button>

          <button
            type="button"
            onClick={handleResume}
            className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#ff6b00] px-5 py-2.5 text-xs font-extrabold text-white shadow-sm transition hover:bg-[#e85c00] sm:text-sm"
          >
            Lanjutkan Pembayaran
            <span aria-hidden="true">→</span>
          </button>
        </div>
      </div>
    </section>
  );
}
