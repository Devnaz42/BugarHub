import { useEffect, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import TrainerPageLayout from "../../components/TrainerPageLayout";
import { AdminIcon } from "../../components/AdminSidebar";
import { getStaffSession } from "../../utils/staffSession";
import { apiRequest } from "../../lib/apiClient";

function parseLocalDate(dateValue) {
  if (!dateValue) return null;

  const [year, month, day] = String(dateValue)
    .slice(0, 10)
    .split("-")
    .map(Number);

  if (!year || !month || !day) return null;

  return new Date(year, month - 1, day);
}

function formatMonthLabel(date) {
  return date.toLocaleDateString("id-ID", { month: "short" });
}

function TrainerStatisticsPage() {
  const trainer = getStaffSession();
  const isTrainer = trainer?.role === "trainer";

  const [bookings, setBookings] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState("");
  const [reloadKey, setReloadKey] = useState(0);

  useEffect(() => {
    if (!isTrainer) return undefined;

    let isActive = true;

    const loadBookings = async () => {
      try {
        const data = await apiRequest("/trainer/pt-bookings");

        if (isActive) {
          setBookings(data?.bookings || []);
          setError("");
        }
      } catch (loadError) {
        if (isActive) {
          setError(
            loadError.message ||
              "Gagal mengambil statistik sesi."
          );
        }
      } finally {
        if (isActive) setIsLoading(false);
      }
    };

    const handleRefresh = () => {
      setIsLoading(true);
      void loadBookings();
    };

    void loadBookings();
    window.addEventListener("focus", handleRefresh);

    return () => {
      isActive = false;
      window.removeEventListener("focus", handleRefresh);
    };
  }, [isTrainer, reloadKey]);

  const now = new Date();
  const currentMonth = now.getMonth();
  const currentYear = now.getFullYear();
  const monthLabel = now.toLocaleDateString("id-ID", {
    month: "long",
    year: "numeric",
  });

  const currentMonthBookings = bookings.filter((booking) => {
    const bookingDate = parseLocalDate(booking.booking_date);

    return (
      bookingDate &&
      bookingDate.getMonth() === currentMonth &&
      bookingDate.getFullYear() === currentYear
    );
  });

  const completed = currentMonthBookings.filter(
    (booking) => booking.booking_status === "completed"
  ).length;
  const cancelled = currentMonthBookings.filter(
    (booking) => booking.booking_status === "cancelled"
  ).length;
  // Hanya sesi terkonfirmasi yang belum berakhir dihitung sebagai "menunggu pelaksanaan".
  const bookingHasEnded = (booking) => {
    const date = String(booking.booking_date || booking.date || "").slice(0, 10);
    const end = String(booking.end_time || booking.endTime || booking.start_time || "").slice(0, 5);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(end)) return false;
    const endMs = new Date(`${date}T${end}:00`).getTime();
    return Number.isFinite(endMs) && endMs <= now.getTime();
  };
  const confirmed = currentMonthBookings.filter(
    (booking) => booking.booking_status === "confirmed" && !bookingHasEnded(booking)
  ).length;
  const cancellationRequested = currentMonthBookings.filter(
    (booking) => booking.booking_status === "cancellation_requested"
  ).length;
  const totalSessions = completed + confirmed;

  const monthlyBars = Array.from({ length: 6 }, (_, index) => {
    const monthDate = new Date(currentYear, currentMonth - 5 + index, 1);
    const value = bookings.filter((booking) => {
      if (booking.booking_status !== "completed") return false;

      const bookingDate = parseLocalDate(booking.booking_date);
      return (
        bookingDate &&
        bookingDate.getMonth() === monthDate.getMonth() &&
        bookingDate.getFullYear() === monthDate.getFullYear()
      );
    }).length;

    return {
      label: formatMonthLabel(monthDate),
      value,
      key: `${monthDate.getFullYear()}-${monthDate.getMonth()}`,
    };
  });

  const maxBar = Math.max(...monthlyBars.map((bar) => bar.value), 1);

  if (!isTrainer) {
    return <Navigate to="/admin/login" replace />;
  }

  return (
    <TrainerPageLayout
      title="Statistik Sesi"
      subtitle="Pantau total sesi latihan, pembatalan, dan aktivitasmu dalam periode berjalan."
    >
      <section className="flex flex-col justify-between gap-3 rounded-2xl border border-[#e5e9ef] bg-white p-5 sm:flex-row sm:items-center sm:p-6">
        <div>
          <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#ff6b00]">
            Periode laporan
          </p>
          <h2 className="mt-1 text-xl font-extrabold text-[#263346]">
            {monthLabel}
          </h2>
          <p className="mt-1 text-sm text-[#7b899e]">
            Ringkasan aktivitas berdasarkan sesi PT yang tercatat.
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => {
              setIsLoading(true);
              setReloadKey((value) => value + 1);
            }}
            disabled={isLoading}
            className="inline-flex min-h-10 w-fit items-center gap-2 rounded-lg border border-[#dfe5ed] px-4 text-sm font-semibold text-[#526177] transition hover:bg-[#f8fafc] disabled:cursor-not-allowed disabled:opacity-60"
          >
            <AdminIcon name="refresh" className="h-4 w-4" />
            {isLoading ? "Memuat..." : "Muat ulang"}
          </button>
          <Link
            to="/trainer/bookings"
            className="inline-flex min-h-10 w-fit items-center gap-2 rounded-lg border border-[#ffd7bd] px-4 text-sm font-bold text-[#e85f00] hover:bg-[#fff8f3]"
          >
            Lihat sesi <AdminIcon name="chevron" className="h-4 w-4" />
          </Link>
        </div>
      </section>

      {error && (
        <div
          role="alert"
          className="mt-4 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          {error}
        </div>
      )}

      <section className="mt-5 grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <Stat
          label="Sesi selesai"
          value={isLoading ? "—" : String(completed)}
          detail="Pada bulan berjalan"
          icon="check"
        />
        <Stat
          label="Sesi terkonfirmasi"
          value={isLoading ? "—" : String(confirmed)}
          detail="Menunggu pelaksanaan"
          icon="calendar"
        />
        <Stat
          label="Sesi dibatalkan"
          value={isLoading ? "—" : String(cancelled)}
          detail="Pada bulan berjalan"
          icon="clock"
        />
        <Stat
          label="Total sesi"
          value={isLoading ? "—" : String(totalSessions)}
          detail="Sesi selesai + terkonfirmasi"
          icon="calendar"
        />
      </section>

      <section className="mt-5 grid gap-5 xl:grid-cols-[1.3fr_0.9fr]">
        <article className="rounded-xl border border-[#e5e9ef] bg-white p-5 sm:p-6">
          <div>
            <h2 className="text-lg font-extrabold text-[#263346]">
              Tren penyelesaian sesi
            </h2>
            <p className="mt-1 text-sm text-[#7b899e]">
              Jumlah sesi PT yang selesai dalam enam bulan terakhir.
            </p>
          </div>

          <div className="mt-6 flex h-64 items-end gap-3 border-b border-[#e8ecf2] px-1 pb-0 sm:gap-5 sm:px-3">
            {monthlyBars.map((bar) => (
              <div
                key={bar.key}
                className="flex h-full flex-1 flex-col items-center justify-end gap-2"
              >
                <span className="text-xs font-bold text-[#65758c]">
                  {isLoading ? "—" : bar.value}
                </span>
                <div
                  className="flex w-full max-w-[48px] items-end justify-center"
                  style={{ height: "78%" }}
                >
                  <div
                    title={`${bar.value} sesi`}
                    className="w-full rounded-t-lg bg-[#ff8b3d] transition-all"
                    style={{
                      height: `${Math.max((bar.value / maxBar) * 100, 2)}%`,
                    }}
                  />
                </div>
                <span className="pb-2 text-xs font-semibold text-[#8997aa]">
                  {bar.label}
                </span>
              </div>
            ))}
          </div>
          <p className="mt-3 text-xs leading-5 text-[#94a0b1]">
            Grafik dihitung dari booking PT yang sudah selesai.
          </p>
        </article>

        <article className="rounded-xl border border-[#e5e9ef] bg-white p-5 sm:p-6">
          <h2 className="text-lg font-extrabold text-[#263346]">
            Ringkasan aktivitas
          </h2>
          <p className="mt-1 text-sm text-[#7b899e]">
            Status sesi PT dalam periode ini.
          </p>
          <div className="mt-5 space-y-4">
            <ProgressRow
              label="Selesai"
              value={completed}
              total={Math.max(currentMonthBookings.length, 1)}
              color="bg-emerald-500"
            />
            <ProgressRow
              label="Dikonfirmasi"
              value={confirmed}
              total={Math.max(currentMonthBookings.length, 1)}
              color="bg-[#ff8b3d]"
            />
            <ProgressRow
              label="Dibatalkan"
              value={cancelled}
              total={Math.max(currentMonthBookings.length, 1)}
              color="bg-slate-400"
            />
            <ProgressRow
              label="Menunggu pembatalan"
              value={cancellationRequested}
              total={Math.max(currentMonthBookings.length, 1)}
              color="bg-amber-400"
            />
          </div>
          <div className="mt-6 rounded-xl bg-[#f8fafc] p-4">
            <p className="text-sm font-bold text-[#344155]">
              Tips untuk evaluasi
            </p>
            <p className="mt-1 text-xs leading-5 text-[#7b899e]">
              Pantau status sesi dan pembatalan secara berkala agar jadwal
              latihan tetap akurat.
            </p>
          </div>
        </article>
      </section>

      {!isLoading && bookings.length === 0 && !error && (
        <p className="mt-4 rounded-xl border border-dashed border-[#dfe5ed] px-4 py-5 text-center text-sm text-[#8a97aa]">
          Belum ada riwayat booking PT untuk Trainer ini.
        </p>
      )}
    </TrainerPageLayout>
  );
}

function Stat({ label, value, detail, icon }) {
  return (
    <article className="rounded-xl border border-[#e5e9ef] bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-[#718099]">{label}</p>
        <span className="flex h-9 w-9 items-center justify-center rounded-xl bg-[#f3f6fa] text-[#74849c]">
          <AdminIcon name={icon} className="h-4 w-4" />
        </span>
      </div>
      <p className="mt-2 text-3xl font-extrabold text-[#263346]">{value}</p>
      <p className="mt-1 text-xs text-[#8a97aa]">{detail}</p>
    </article>
  );
}

function ProgressRow({ label, value, total, color }) {
  const width = Math.min(100, (value / total) * 100);

  return (
    <div>
      <div className="mb-2 flex items-center justify-between gap-3 text-sm">
        <span className="font-semibold text-[#526177]">{label}</span>
        <span className="text-xs font-bold text-[#7b899e]">{value}</span>
      </div>
      <div className="h-2.5 overflow-hidden rounded-full bg-[#edf1f6]">
        <div
          className={`h-full rounded-full ${color}`}
          style={{ width: `${width}%` }}
        />
      </div>
    </div>
  );
}

export default TrainerStatisticsPage;
