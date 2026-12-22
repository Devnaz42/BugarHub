import { useEffect, useMemo, useState } from "react";
import { Link, Navigate } from "react-router-dom";
import TrainerPageLayout from "../../components/TrainerPageLayout";
import { AdminIcon } from "../../components/AdminSidebar";
import { getStaffSession } from "../../utils/staffSession";
import {
  formatDate,
} from "../../utils/trainerWorkspaceData";
import { fetchCurrentTrainerClassParticipants } from "../../utils/classSupabaseData";
import { apiRequest } from "../../lib/apiClient";

const FILTERS = [
  { id: "all", label: "Semua aktivitas" },
  { id: "pt", label: "Booking PT" },
  { id: "class", label: "Peserta kelas" },
  { id: "completed", label: "Selesai" },
];

function formatDatabaseTime(value) {
  return String(value || "").slice(0, 5);
}

function mapTrainerPTBooking(row) {
  return {
    id: row.booking_id,
    trainerId: row.trainer_id,
    member: row.member_name || "Member BugarHub",
    type: row.activity || "Personal Training",
    date: row.booking_date,
    startTime: formatDatabaseTime(row.start_time),
    endTime: formatDatabaseTime(row.end_time),
    room: row.location || "Area Gym BugarHub",
    status: row.booking_status,
    note: row.note || "",
    cancellationReason: row.cancellation_reason || "",
    previousStatusBeforeCancellation: row.previous_status,
    ptCreditCharged: Boolean(row.pt_credit_charged),
    refundProcessed: Boolean(row.refund_processed),
    createdAt: row.created_at,
    kind: "pt",
  };
}

async function fetchTrainerPTBookings() {
  const data = await apiRequest("/trainer/pt-bookings");
  return (data?.bookings || []).map(mapTrainerPTBooking);
}

function TrainerBookingsPage() {
  const trainer = getStaffSession();

  const [ptSessions, setPTSessions] = useState([]);
  const [classReservations, setClassReservations] = useState([]);
  const [ptLoading, setPTLoading] = useState(true);
  const [ptError, setPTError] = useState("");
  const [filter, setFilter] = useState("all");
  const [notice, setNotice] = useState("");
  const [noticeType, setNoticeType] = useState("success");
  const showNotice = (text, type = "success") => {
    setNoticeType(type);
    setNotice(text);
  };
  const [processingBookingId, setProcessingBookingId] = useState("");
  const [cancellationTarget, setCancellationTarget] = useState(null);
  const [cancellationReason, setCancellationReason] = useState("");
  const [isSubmittingCancellation, setIsSubmittingCancellation] = useState(false);
  const [nowMs, setNowMs] = useState(() => Date.now());

  useEffect(() => {
    const timer = window.setInterval(() => setNowMs(Date.now()), 30000);
    return () => window.clearInterval(timer);
  }, []);

  useEffect(() => {
    let isMounted = true;

    const loadBookings = async () => {
      try {
        const bookings = await fetchTrainerPTBookings();
        if (!isMounted) return;
        setPTSessions(bookings);
        setPTError("");
      } catch (error) {
        if (!isMounted) return;
        setPTError(error.message || "Gagal mengambil booking PT.");
      } finally {
        if (isMounted) setPTLoading(false);
      }
    };

    const handleRefresh = () => {
      void loadBookings();
    };

    void loadBookings();
    window.addEventListener("focus", handleRefresh);

    return () => {
      isMounted = false;
      window.removeEventListener("focus", handleRefresh);
    };
  }, []);

  const refreshClasses = async () => {
    try {
      const rows = await fetchCurrentTrainerClassParticipants();
      setClassReservations(rows);
    } catch (error) {
      console.error("Gagal mengambil peserta kelas:", error);
    }
  };

  useEffect(() => {
    let isMounted = true;

    const loadClasses = async () => {
      try {
        const rows = await fetchCurrentTrainerClassParticipants();
        if (isMounted) setClassReservations(rows);
      } catch (error) {
        console.error("Gagal mengambil peserta kelas:", error);
      }
    };

    void loadClasses();
    window.addEventListener("focus", loadClasses);
    const pollId = window.setInterval(loadClasses, 20000);

    return () => {
      isMounted = false;
      window.removeEventListener("focus", loadClasses);
      window.clearInterval(pollId);
    };
  }, []);

  const trainerClassReservations = useMemo(
    () => classReservations
      .filter((reservation) => (
        reservation.reservationType === "trainer_class"
      ))
      .map((reservation) => ({
        ...reservation,
        id: reservation.id,
        kind: "class",
        member: reservation.memberName || reservation.member || "Member BugarHub",
        type: reservation.className || "Kelas BugarHub",
        date: reservation.dateISO || reservation.date,
        startTime: reservation.startTime || reservation.time || "09:00",
        endTime: reservation.endTime || "10:00",
        note: reservation.note || `Terdaftar pada ${reservation.category || "kelas"}`,
      })),
    [classReservations],
  );

  const rows = useMemo(() => {
    const allRows = [
      ...ptSessions
        .filter((session) => ["confirmed", "completed"].includes(session.status))
        .map((session) => ({
          ...session,
          kind: "pt",
          member: session.member || "Member",
          type: session.type || "Personal Training",
        })),
      ...trainerClassReservations
        .filter((reservation) => ["confirmed", "completed"].includes(reservation.status)),
    ];

    const hasEnded = (item) => {
      const date = String(item.date || "").slice(0, 10);
      const end = String(item.endTime || item.startTime || "").slice(0, 5);
      if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(end)) return false;
      const endMs = new Date(date + "T" + end + ":00").getTime();
      return Number.isFinite(endMs) && endMs <= nowMs;
    };

    return allRows
      .filter((item) => {
        if (filter !== "completed" && hasEnded(item)) return false;
        // Sesi selesai tidak ditampilkan pada daftar aktivitas/booking aktif.
        // Riwayatnya tetap tersedia melalui filter "Selesai".
        if (filter === "completed") return item.status === "completed";
        if (item.status === "completed") return false;
        if (filter === "pt") return item.kind === "pt";
        if (filter === "class") return item.kind === "class";
        return filter === "all";
      })
      .sort((a, b) => (
        `${a.date || ""} ${a.startTime || ""}`.localeCompare(`${b.date || ""} ${b.startTime || ""}`)
      ));
  }, [ptSessions, trainerClassReservations, filter, nowMs]);

  // Semua sesi PT terkonfirmasi, termasuk yang sudah lewat tetapi belum ditandai selesai,
  // agar PT tetap bisa menekan "Tandai selesai" setelah waktu sesi berakhir.
  const activePTSessions = useMemo(
    () => ptSessions
      .filter((session) => session.status === "confirmed")
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`)),
    [ptSessions],
  );

  const sessionHasEnded = (session) => {
    const date = String(session.date || "").slice(0, 10);
    const end = String(session.endTime || session.startTime || "").slice(0, 5);
    if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || !/^\d{2}:\d{2}$/.test(end)) return false;
    const endMs = new Date(`${date}T${end}:00`).getTime();
    return Number.isFinite(endMs) && endMs <= nowMs;
  };

  const cancellationRequests = useMemo(
    () => ptSessions
      .filter((session) => session.status === "cancellation_requested")
      .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`)),
    [ptSessions],
  );

  if (!trainer || trainer.role !== "trainer") {
    return <Navigate to="/admin/login" replace />;
  }

  const activeClassCount = trainerClassReservations
    .filter((item) => ["confirmed", "completed"].includes(item.status)).length;
  const completedCount = ptSessions.filter((item) => item.status === "completed").length
    + trainerClassReservations.filter((item) => item.status === "completed").length;

  async function refreshPTBookings() {
    const bookings = await fetchTrainerPTBookings();
    setPTSessions(bookings);
    setPTError("");
    return bookings;
  }

  async function completePTSession(session) {
    const confirmed = window.confirm(
      `Tandai sesi ${session.member} pada ${formatDate(session.date)} pukul ${session.startTime}–${session.endTime} sebagai selesai?`,
    );
    if (!confirmed) return;

    setProcessingBookingId(session.id);
    setNotice("");

    try {
      await apiRequest(`/trainer/pt-bookings/${encodeURIComponent(session.id)}/complete`, {
        method: "POST",
      });

      await refreshPTBookings();
      showNotice("Sesi PT berhasil ditandai selesai.");
    } catch (error) {
      showNotice(error.message || "Gagal menyelesaikan sesi PT.", "error");
    } finally {
      setProcessingBookingId("");
    }
  }

  function openTrainerCancellation(session) {
    setCancellationTarget(session);
    setCancellationReason("");
    setNotice("");
  }

  async function submitTrainerCancellation(event) {
    event.preventDefault();

    const session = cancellationTarget;
    const reason = cancellationReason.trim();

    if (!session || reason.length < 3) {
      showNotice("Tuliskan alasan pembatalan minimal 3 karakter.", "error");
      return;
    }

    setIsSubmittingCancellation(true);

    try {
      await apiRequest(`/trainer/pt-bookings/${encodeURIComponent(session.id)}/cancel-request`, {
        method: "POST",
        body: { reason },
      });

      await refreshPTBookings();
      showNotice(
        "Permintaan pembatalan berhasil dikirim kepada Admin. PT Credits akan dikembalikan kepada Member jika pembatalan disetujui.",
      );
      setCancellationTarget(null);
      setCancellationReason("");
    } catch (error) {
      showNotice(error.message || "Gagal mengajukan pembatalan sesi.", "error");
    } finally {
      setIsSubmittingCancellation(false);
    }
  }

  async function handleManualRefresh() {
    setPTLoading(true);
    void refreshClasses();
    try {
      await refreshPTBookings();
    } catch (error) {
      setPTError(error.message || "Gagal mengambil booking PT.");
    } finally {
      setPTLoading(false);
    }
  }

  const actions = (
    <>
      <button
        type="button"
        onClick={handleManualRefresh}
        disabled={ptLoading}
        className="inline-flex min-h-10 items-center gap-2 rounded-lg border border-[#e5e9ef] bg-white px-4 text-sm font-bold text-[#526177] transition hover:bg-[#f8fafc] disabled:cursor-not-allowed disabled:opacity-60"
      >
        <AdminIcon name="activity" className="h-4 w-4" />
        {ptLoading ? "Memuat..." : "Muat ulang"}
      </button>
      <Link
        to="/trainer/schedule"
        className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#ff6b00] px-4 text-sm font-bold text-white transition hover:bg-[#eb6200]"
      >
        <AdminIcon name="calendar" className="h-4 w-4" />
        Lihat kalender
      </Link>
    </>
  );

  return (
    <TrainerPageLayout
      title="Sesi & Booking"
      subtitle="Daftar member yang bergabung pada sesi PT dan kelas, serta pengelolaan sesi."
      actions={actions}
    >
      {notice && (
        <div
          role="status"
          aria-live="polite"
          className={`mb-4 flex items-start justify-between gap-3 rounded-xl border px-4 py-3 text-sm ${
            noticeType === "error"
              ? "border-[#fecdd3] bg-[#fff1f2] text-[#b42318]"
              : "border-[#cfeedd] bg-[#f0fbf5] text-[#176b43]"
          }`}
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice("")}
            aria-label="Tutup pemberitahuan"
            className="font-bold"
          >
            ×
          </button>
        </div>
      )}

      {ptError && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <span>{ptError}</span>
          <button
            type="button"
            onClick={handleManualRefresh}
            className="font-bold underline"
          >
            Coba lagi
          </button>
        </div>
      )}

      <section className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <SummaryCard
          label="Booking PT"
          value={ptLoading ? "—" : String(ptSessions.filter((item) => ["confirmed", "completed"].includes(item.status)).length)}
          icon="activity"
          desc="Slot PT yang berhasil diambil"
        />
        <SummaryCard
          label="Peserta kelas"
          value={String(activeClassCount)}
          icon="calendar"
          desc="Member terdaftar pada kelas"
        />
        <SummaryCard
          label="Permintaan pembatalan"
          value={ptLoading ? "—" : String(cancellationRequests.length)}
          icon="clock"
          accent={cancellationRequests.length > 0}
          desc="Menunggu keputusan Admin"
        />
        <SummaryCard
          label="Sesi selesai"
          value={ptLoading ? "—" : String(completedCount)}
          icon="check"
          desc="Sesi PT dan kelas"
        />
      </section>

      {cancellationRequests.length > 0 && (
        <section className="mt-5 rounded-xl border border-amber-200 bg-white p-4 sm:p-5">
          <div>
            <h2 className="text-lg font-extrabold text-[#263346]">Permintaan pembatalan sesi</h2>
            <p className="mt-1 text-sm text-[#7b899e]">
              Pengajuan pembatalan (dari Member maupun PT) menunggu persetujuan Admin. PT Credits akan dikembalikan setelah Admin menyetujui pembatalan.
            </p>
          </div>
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            {cancellationRequests.map((session) => (
              <article key={session.id} className="rounded-xl border border-amber-100 bg-[#fffaf5] p-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="font-extrabold text-[#263346]">{session.member} · {session.type}</p>
                    <p className="mt-1 text-xs text-[#7b899e]">{session.id}</p>
                    <p className="mt-2 text-sm text-[#526177]">
                      {formatDate(session.date, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
                      {" · "}{session.startTime}–{session.endTime}
                    </p>
                  </div>
                  <span className="rounded-full bg-amber-100 px-2.5 py-1 text-[10px] font-bold text-amber-800">
                    Menunggu Admin
                  </span>
                </div>
                {session.cancellationReason && (
                  <p className="mt-3 rounded-lg bg-white px-3 py-2 text-sm text-[#7b4a2a]">
                    Alasan: {session.cancellationReason}
                  </p>
                )}
              </article>
            ))}
          </div>
        </section>
      )}

      {activePTSessions.length > 0 && (
        <section className="mt-5 rounded-xl border border-[#e5e9ef] bg-white p-4 sm:p-5">
          <div>
            <h2 className="text-lg font-extrabold text-[#263346]">Sesi PT aktif &amp; perlu diselesaikan</h2>
            <p className="mt-1 text-sm text-[#7b899e]">
              Tombol "Tandai selesai" aktif setelah waktu sesi berakhir. Sesi yang sudah lewat tetapi belum ditandai selesai tetap tampil di sini. Pembatalan Trainer akan dikirim kepada Admin untuk diproses.
            </p>
          </div>
          <div className="mt-4 grid gap-3 lg:grid-cols-2">
            {activePTSessions.map((session) => (
              <article
                key={session.id}
                className="flex flex-col gap-3 rounded-xl border border-[#e8ecf2] p-4 sm:flex-row sm:items-center sm:justify-between"
              >
                <div>
                  <p className="font-extrabold text-[#263346]">{session.member} · {session.type}</p>
                  <p className="mt-1 text-xs text-[#8a97aa]">{session.id}</p>
                  <p className="mt-2 text-sm text-[#526177]">
                    {formatDate(session.date, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
                    {" · "}{session.startTime}–{session.endTime}
                  </p>
                </div>
                <div className="flex shrink-0 flex-wrap gap-2">
                  <button
                    type="button"
                    onClick={() => completePTSession(session)}
                    disabled={processingBookingId === session.id || !sessionHasEnded(session)}
                    title={sessionHasEnded(session) ? "Tandai sesi ini selesai" : `Bisa ditandai selesai setelah pukul ${session.endTime}`}
                    className="rounded-lg border border-emerald-200 px-3 py-2 text-xs font-bold text-emerald-700 transition hover:bg-emerald-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    {processingBookingId === session.id
                      ? "Memproses..."
                      : sessionHasEnded(session)
                        ? "Tandai selesai"
                        : "Selesai setelah sesi berakhir"}
                  </button>
                  {!sessionHasEnded(session) && (
                  <button
                    type="button"
                    onClick={() => openTrainerCancellation(session)}
                    disabled={processingBookingId === session.id}
                    className="rounded-lg border border-red-200 px-3 py-2 text-xs font-bold text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    Batalkan sesi
                  </button>
                  )}
                </div>
              </article>
            ))}
          </div>
        </section>
      )}

      <section className="mt-5 rounded-xl border border-[#e5e9ef] bg-white p-4 sm:p-6">
        <div className="flex flex-col justify-between gap-3 lg:flex-row lg:items-center">
          <div>
            <h2 className="text-lg font-extrabold text-[#263346]">Daftar sesi dan member</h2>
            <p className="mt-1 text-sm text-[#7b899e]">
              Booking PT aktif ditampilkan di sini. Sesi selesai dapat dilihat melalui filter Selesai. Peserta kelas yang terdaftar juga ditampilkan di sini.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {FILTERS.map((item) => (
              <button
                type="button"
                key={item.id}
                onClick={() => setFilter(item.id)}
                className={`rounded-lg px-3 py-2 text-xs font-bold transition ${filter === item.id ? "bg-[#fff0e5] text-[#e85f00]" : "bg-[#f5f7fa] text-[#74839a] hover:bg-[#edf0f5]"}`}
              >
                {item.label}
              </button>
            ))}
          </div>
        </div>

        <div className="mt-4 overflow-x-auto rounded-lg border border-[#e8ecf2]">
          <table className="w-full min-w-[740px] border-collapse text-left text-sm">
            <thead className="bg-[#f8fafc] text-xs uppercase tracking-wide text-[#8794a8]">
              <tr>
                <th className="px-4 py-3 font-bold">Member / ID</th>
                <th className="px-4 py-3 font-bold">Aktivitas</th>
                <th className="px-4 py-3 font-bold">Tanggal & waktu</th>
                <th className="px-4 py-3 font-bold">Catatan</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#edf0f4]">
              {ptLoading ? (
                <tr>
                  <td colSpan={4} className="px-4 py-12 text-center text-sm text-[#8a97aa]">
                    Memuat booking PT...
                  </td>
                </tr>
              ) : rows.length === 0 ? (
                <tr>
                  <td colSpan={4} className="px-4 py-12 text-center text-sm text-[#8a97aa]">
                    Belum ada booking PT atau peserta kelas pada filter ini.
                  </td>
                </tr>
              ) : rows.map((session) => (
                <tr key={`${session.kind}-${session.id}`} className="align-top hover:bg-[#fcfdff]">
                  <td className="px-4 py-4">
                    <p className="font-bold text-[#344155]">{session.member || "Member"}</p>
                    <p className="mt-1 text-xs text-[#8a97aa]">{session.id}</p>
                    <span className={`mt-2 inline-flex rounded-full px-2 py-1 text-[10px] font-bold ${session.kind === "class" ? "bg-orange-50 text-orange-700" : "bg-slate-100 text-slate-600"}`}>
                      {session.kind === "class" ? "Peserta kelas" : "Booking PT"}
                    </span>
                  </td>
                  <td className="px-4 py-4 text-[#607089]">{session.type}</td>
                  <td className="px-4 py-4">
                    <p className="font-semibold text-[#344155]">
                      {formatDate(session.date, { weekday: "short", day: "numeric", month: "short", year: "numeric" })}
                    </p>
                    <p className="mt-1 text-xs text-[#8a97aa]">{session.startTime}–{session.endTime}</p>
                  </td>
                  <td className="max-w-[240px] px-4 py-4 text-xs leading-5 text-[#7b899e]">
                    {session.note || "—"}
                    {session.cancellationReason && (
                      <p className="mt-2 rounded bg-amber-50 p-2 text-[11px] leading-4 text-amber-800">
                        Alasan: {session.cancellationReason}
                      </p>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      {cancellationTarget && (
        <div
          className="fixed inset-0 z-[100] flex items-center justify-center bg-[#172033]/45 p-4 backdrop-blur-[2px]"
          onMouseDown={(event) => {
            if (event.target === event.currentTarget && !isSubmittingCancellation) {
              setCancellationTarget(null);
            }
          }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="trainer-cancel-title"
            className="w-full max-w-lg rounded-2xl border border-[#e5e9ef] bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-[#f56600]">Sesi & Booking</p>
                <h2 id="trainer-cancel-title" className="mt-1 text-xl font-black text-[#263346]">Ajukan pembatalan sesi</h2>
                <p className="mt-1 text-sm leading-6 text-[#7b899e]">
                  Permintaan ini akan dikirim kepada Admin. PT Credits Member dikembalikan jika pembatalan disetujui.
                </p>
              </div>
              <button
                type="button"
                onClick={() => setCancellationTarget(null)}
                disabled={isSubmittingCancellation}
                className="rounded-lg px-2 py-1 text-xl text-[#7b8798] hover:bg-slate-100 disabled:opacity-50"
                aria-label="Tutup dialog"
              >
                ×
              </button>
            </div>

            <div className="mt-4 rounded-xl bg-[#f8fafc] p-3 text-sm">
              <p className="font-bold text-[#263346]">{cancellationTarget.member} · {cancellationTarget.type}</p>
              <p className="mt-1 text-[#738095]">
                {formatDate(cancellationTarget.date, { weekday: "long", day: "numeric", month: "long", year: "numeric" })}
                {" · "}{cancellationTarget.startTime}–{cancellationTarget.endTime}
              </p>
              <p className="mt-1 text-xs text-[#8a97aa]">ID sesi: {cancellationTarget.id}</p>
            </div>

            <form className="mt-4" onSubmit={submitTrainerCancellation}>
              <label htmlFor="trainer-cancellation-reason" className="mb-2 block text-sm font-bold text-[#344155]">
                Alasan pembatalan
              </label>
              <textarea
                id="trainer-cancellation-reason"
                value={cancellationReason}
                onChange={(event) => setCancellationReason(event.target.value)}
                minLength={3}
                required
                rows={4}
                disabled={isSubmittingCancellation}
                placeholder="Contoh: Trainer berhalangan hadir karena sakit..."
                className="w-full resize-y rounded-xl border border-[#dce2e9] px-3 py-2.5 text-sm text-[#263346] outline-none transition placeholder:text-[#a0aaba] focus:border-[#ff6b00] focus:ring-4 focus:ring-[#ff6b00]/10 disabled:bg-slate-50"
              />
              <div className="mt-4 flex flex-col-reverse justify-end gap-2 sm:flex-row">
                <button
                  type="button"
                  onClick={() => setCancellationTarget(null)}
                  disabled={isSubmittingCancellation}
                  className="rounded-xl border border-[#dce2e9] px-4 py-2.5 text-sm font-bold text-[#68778d] hover:bg-slate-50 disabled:opacity-50"
                >
                  Kembali
                </button>
                <button
                  type="submit"
                  disabled={cancellationReason.trim().length < 3 || isSubmittingCancellation}
                  className="rounded-xl bg-[#ff6b00] px-4 py-2.5 text-sm font-extrabold text-white transition hover:bg-[#e85f00] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  {isSubmittingCancellation ? "Mengirim..." : "Kirim permintaan"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </TrainerPageLayout>
  );
}

function SummaryCard({ label, value, icon, accent, desc }) {
  return (
    <article className="rounded-xl border border-[#e5e9ef] bg-white p-4">
      <div className="flex items-start justify-between gap-3">
        <p className="text-sm text-[#718099]">{label}</p>
        <span className={`flex h-9 w-9 items-center justify-center rounded-xl ${accent ? "bg-[#fff1e7] text-[#f56600]" : "bg-[#f3f6fa] text-[#74849c]"}`}>
          <AdminIcon name={icon} className="h-4 w-4" />
        </span>
      </div>
      <p className="mt-2 text-3xl font-extrabold text-[#263346]">{value}</p>
      <p className="mt-1 text-xs text-[#8a97aa]">{desc}</p>
    </article>
  );
}

export default TrainerBookingsPage;
