
import { useEffect, useState } from "react";
import {
  fetchMembershipOrder,
  cancelMembershipOrder,
  syncMidtransOrderStatus,
} from "../utils/membershipSupabaseData";
import ConfirmModal from "./ConfirmModal";

function formatCountdown(milliseconds) {
  const totalSeconds = Math.max(
    0,
    Math.floor(milliseconds / 1000)
  );

  const minutes = Math.floor(totalSeconds / 60);
  const seconds = totalSeconds % 60;

  return `${String(minutes).padStart(2, "0")}:${String(
    seconds
  ).padStart(2, "0")}`;
}

export default function MembershipOrderStatus({
  orderId,
  onOrderClosed,
  onOrderPaid,
}) {
  const [order, setOrder] = useState(null);
  const [now, setNow] = useState(0);
  const [isLoading, setIsLoading] = useState(true);
  const [isCancelling, setIsCancelling] = useState(false);
  const [showCancelModal, setShowCancelModal] = useState(false);
  const [error, setError] = useState("");

  // Membaca status order dan memperbaruinya secara berkala.
  useEffect(() => {
    let isMounted = true;

    async function refreshOrder() {
      if (!orderId) {
        setError("ID pesanan tidak ditemukan.");
        setIsLoading(false);
        return;
      }

      try {
        let result = await fetchMembershipOrder(orderId);

        if (
          result.paymentStatus === "pending" &&
          result.orderStatus === "pending" &&
          result.midtransOrderId
        ) {
          const syncResult = await syncMidtransOrderStatus(orderId);
          if (
            syncResult?.paymentStatus &&
            syncResult.paymentStatus !== result.paymentStatus
          ) {
            result = await fetchMembershipOrder(orderId);
          }
        }

        if (isMounted) {
          setOrder(result);
          setNow(Date.now());
          setError("");

          if (
            result.paymentStatus === "paid" &&
            result.orderStatus === "paid"
          ) {
            window.dispatchEvent(new Event("bugarhub-membership-updated"));
            onOrderPaid?.(result);
          }
        }
      } catch (err) {
        if (isMounted) {
          setError(err.message || "Gagal memeriksa pesanan.");
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    refreshOrder();

    // Periksa perubahan status dari database setiap 5 detik.
    const refreshInterval = window.setInterval(
      refreshOrder,
      5000
    );

    return () => {
      isMounted = false;
      window.clearInterval(refreshInterval);
    };
  }, [orderId, onOrderPaid]);

  // Memperbarui countdown setiap detik.
  useEffect(() => {
    const timer = window.setInterval(() => {
      setNow(Date.now());
    }, 1000);

    return () => window.clearInterval(timer);
  }, []);

  const expirationTime = order?.expiresAt
    ? Date.parse(order.expiresAt)
    : NaN;

  const remainingTime =
    now > 0 && Number.isFinite(expirationTime)
      ? Math.max(0, expirationTime - now)
      : null;

  const isPending =
    order?.paymentStatus === "pending" &&
    order?.orderStatus === "pending";

  const isTimeExpired =
    isPending &&
    remainingTime !== null &&
    remainingTime <= 0;

  const statusLabels = {
    pending: "Menunggu Pembayaran",
    paid: "Pembayaran Terverifikasi",
    cancelled: "Pesanan Dibatalkan",
    expired: "Pesanan Kedaluwarsa",
    failed: "Pembayaran Gagal",
    refunded: "Pembayaran Dikembalikan",
  };

  async function confirmCancelOrder() {
    setIsCancelling(true);
    setError("");

    try {
      await cancelMembershipOrder(orderId);

      const updatedOrder = await fetchMembershipOrder(orderId);
      setOrder(updatedOrder);
      setShowCancelModal(false);
    } catch (err) {
      setShowCancelModal(false);
      setError(
        err.message || "Gagal membatalkan pesanan."
      );
    } finally {
      setIsCancelling(false);
    }
  }

  if (isLoading) {
    return (
      <section className="mt-5 rounded-2xl border border-[#e1e6eb] bg-white p-5">
        <p className="text-sm text-[#64748b]">
          Memeriksa status pesanan...
        </p>
      </section>
    );
  }

  if (!order) {
    return (
      <section className="mt-5 rounded-2xl border border-red-200 bg-red-50 p-4">
        <p className="text-sm text-red-700">
          {error || "Pesanan tidak dapat ditemukan."}
        </p>
      </section>
    );
  }

  return (
    <section className="mt-5 rounded-2xl border border-[#e1e6eb] bg-white p-5 sm:p-6">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-sm font-semibold text-[#788391]">
            Status Pesanan
          </p>

          <p className="mt-1 font-extrabold text-[#202b3b]">
            {statusLabels[order.orderStatus] ||
              order.orderStatus}
          </p>
        </div>

        {isPending && remainingTime !== null && (
          <div className="rounded-xl bg-[#fff0e5] px-4 py-3 text-center">
            <p className="text-[10px] font-bold uppercase tracking-wide text-[#a65317]">
              Waktu Tersisa
            </p>

            <p className="mt-1 text-2xl font-black tabular-nums text-[#f56600]">
              {formatCountdown(remainingTime)}
            </p>
          </div>
        )}
      </div>

      {isPending && (
        <div className="mt-4">
          {isTimeExpired ? (
            <p className="rounded-xl bg-[#fff7ed] p-3 text-sm leading-5 text-[#9a3412]">
              Waktu pembayaran telah habis. Sistem sedang memperbarui status pesananmu.
            </p>
          ) : (
            <p className="text-sm leading-6 text-[#64748b]">
              Selesaikan pembayaran sebelum waktu habis.
              Status pesanan diperiksa otomatis setiap beberapa
              detik.
            </p>
          )}

          {!isTimeExpired && (
            <button
              type="button"
              onClick={() => setShowCancelModal(true)}
              disabled={isCancelling}
              className="mt-4 min-h-11 w-full rounded-full border border-red-200 bg-white px-5 py-2.5 text-sm font-bold text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-60"
            >
              {isCancelling
                ? "Membatalkan Pesanan..."
                : "Batalkan Pesanan"}
            </button>
          )}
        </div>
      )}

      {order.orderStatus === "cancelled" && (
        <p className="mt-4 rounded-xl bg-gray-100 p-3 text-sm text-gray-700">
          Pesanan berhasil dibatalkan. Kamu dapat memilih
          paket kembali.
        </p>
      )}

      {order.orderStatus === "expired" && (
        <p className="mt-4 rounded-xl bg-[#fff7ed] p-3 text-sm text-[#9a3412]">
          Batas waktu pembayaran telah berakhir. Silakan
          membuat pesanan baru.
        </p>
      )}

      {order.paymentStatus === "paid" && (
        <p className="mt-4 rounded-xl bg-emerald-50 p-3 text-sm text-emerald-700">
          Pembayaran telah terverifikasi oleh sistem.
        </p>
      )}

      {error && (
        <p role="alert" className="mt-4 text-sm text-red-600">
          {error}
        </p>
      )}

      {["cancelled", "expired"].includes(order.orderStatus) && (
        <button
          type="button"
          onClick={() => onOrderClosed?.(order.orderStatus)}
          className="mt-4 min-h-11 w-full rounded-full bg-[#ff6b00] px-5 py-3 text-sm font-extrabold text-white transition hover:bg-[#ed6100]"
        >
          Pilih Paket Kembali
        </button>
      )}

      <p className="mt-4 break-all border-t border-[#edf0f3] pt-3 text-xs text-[#9aa3ae]">
        Order ID: {order.id}
      </p>

      <ConfirmModal
        open={showCancelModal}
        title="Batalkan Pesanan?"
        description="Pesanan dan kode pembayaran Midtrans ini akan dibatalkan. Kamu tetap bisa memilih paket lagi kapan saja."
        confirmLabel="Ya, Batalkan"
        cancelLabel="Kembali"
        tone="danger"
        isLoading={isCancelling}
        onConfirm={confirmCancelOrder}
        onCancel={() => setShowCancelModal(false)}
      />
    </section>
  );
}
