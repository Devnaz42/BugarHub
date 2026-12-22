import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import MemberHeader from "../../components/MemberHeader";
import { MemberNoticeCard, MemberStatusPill } from "../../components/MemberUi";
import {
  cancelClassReservation,
  fetchMemberClassReservations,
  fetchPublishedClasses,
} from "../../utils/classSupabaseData";
import {
  fetchMemberPTBookings,
  requestSupabasePTBookingCancellation,
} from "../../utils/jadwalSayaSupabaseData";
import { fetchMemberMembershipData } from "../../utils/membershipSupabaseData";
import { dispatchMemberScheduleUpdated } from "../../utils/memberNotificationData";

function Icon({ name, className = "h-5 w-5" }) {
  const paths = {
    calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.2" /><path d="M7.5 3v4M16.5 3v4M3.5 9.5h17" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>,
    pin: <><path d="M20 10c0 5-8 11-8 11S4 15 4 10a8 8 0 1 1 16 0Z" /><circle cx="12" cy="10" r="2.5" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
    arrow: <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>,
    dumbbell: <><path d="M6 4v16M18 4v16M3 7h6M15 7h6M3 17h6M15 17h6" /><path d="M9 12h6" /></>,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">{paths[name] || paths.calendar}</svg>;
}

function formatLongDate(value) {
  if (!value) return "Tanggal belum tersedia";
  const date = new Date(`${value}T12:00:00`);
  return new Intl.DateTimeFormat("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" }).format(date);
}

function getLocalDateISO(date = new Date()) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function getDurationLabel(startTime, endTime) {
  if (!startTime || !endTime) return "Durasi belum tersedia";
  const [startHour, startMinute] = startTime.split(":").map(Number);
  const [endHour, endMinute] = endTime.split(":").map(Number);
  const minutes = (endHour * 60 + endMinute) - (startHour * 60 + startMinute);
  return minutes > 0 ? `${minutes} menit` : "Durasi belum tersedia";
}

function mapClassReservations(reservations, classes) {
  const classMap = new Map((classes || []).map((item) => [String(item.id), item]));

  return (reservations || []).map((reservation) => {
    const classItem = classMap.get(String(reservation.class_id));

    return {
      id: reservation.id,
      classId: reservation.class_id,
      status: reservation.status,
      joinedAt: reservation.joined_at,
      cancelledAt: reservation.cancelled_at,
      className: classItem?.title || "Kelas tidak tersedia",
      dateISO: classItem?.date || "",
      dateLabel: formatLongDate(classItem?.date),
      time: classItem?.startTime || "--:--",
      duration: getDurationLabel(classItem?.startTime, classItem?.endTime),
      studio: classItem?.room || "Gym BugarHub",
      floor: classItem?.trainerName ? `Coach ${classItem.trainerName}` : "Trainer BugarHub",
      trainerName: classItem?.trainerName || "",
      capacity: classItem?.capacity ?? null,
      enrolledCount: classItem?.enrolledCount ?? null,
      classStatus: classItem?.status || null,
      hasClassDetails: Boolean(classItem),
    };
  }).sort((a, b) => `${a.dateISO} ${a.time}`.localeCompare(`${b.dateISO} ${b.time}`));
}

export default function JadwalSayaPage() {
  const [classReservations, setClassReservations] = useState([]);
  const [classLoading, setClassLoading] = useState(true);
  const [classError, setClassError] = useState("");
  const [classNotice, setClassNotice] = useState("");
  const [cancellingReservationId, setCancellingReservationId] = useState("");

  const [ptBookings, setPTBookings] = useState([]);
  const [ptEntitlement, setPTEntitlement] = useState({ ptCredits: 0 });
  const [ptLoading, setPTLoading] = useState(true);
  const [ptError, setPTError] = useState("");
  const [ptNotice, setPTNotice] = useState("");
  const [cancellationTarget, setCancellationTarget] = useState(null);
  const [cancellationReason, setCancellationReason] = useState("");
  const [isCancelling, setIsCancelling] = useState(false);

  const activeClassReservations = useMemo(
    () => classReservations.filter((item) => item.status === "joined"),
    [classReservations]
  );

  const refreshClassData = useCallback(async () => {
    setClassLoading(true);
    try {
      const [reservations, publishedClasses] = await Promise.all([
        fetchMemberClassReservations(),
        fetchPublishedClasses(),
      ]);
      setClassReservations(mapClassReservations(reservations, publishedClasses));
      setClassError("");
    } catch (error) {
      setClassError(error.message || "Gagal memuat reservasi kelas.");
    } finally {
      setClassLoading(false);
    }
  }, []);

  const refreshPTData = useCallback(async () => {
    setPTLoading(true);
    try {
      const [bookings, membershipData] = await Promise.all([
        fetchMemberPTBookings(),
        fetchMemberMembershipData(),
      ]);
      setPTBookings(bookings);
      setPTEntitlement({ ptCredits: membershipData.ptCredits });
      setPTError("");
    } catch (error) {
      setPTError(error.message || "Gagal memuat data jadwal PT.");
    } finally {
      setPTLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => {
      void refreshClassData();
      void refreshPTData();
    });

    const handleFocus = () => {
      void refreshClassData();
      void refreshPTData();
    };

    window.addEventListener("focus", handleFocus);
    return () => window.removeEventListener("focus", handleFocus);
  }, [refreshClassData, refreshPTData]);

  async function cancelReservation(reservation) {
    if (!reservation?.id || reservation.status !== "joined") return;

    const today = getLocalDateISO();
    if (reservation.dateISO && reservation.dateISO < today) {
      setClassNotice("Kelas yang sudah lewat tidak dapat dibatalkan dari halaman ini.");
      return;
    }

    const confirmed = window.confirm(`Batalkan reservasi ${reservation.className}?`);
    if (!confirmed) return;

    setCancellingReservationId(reservation.id);
    setClassNotice("");
    try {
      await cancelClassReservation(reservation.id);
      dispatchMemberScheduleUpdated();
      await refreshClassData();
      setClassNotice("Reservasi kelas berhasil dibatalkan. Kuota kelas telah diperbarui.");
    } catch (error) {
      setClassNotice(error.message || "Reservasi kelas gagal dibatalkan.");
    } finally {
      setCancellingReservationId("");
    }
  }

  function openPTCancellation(booking) {
    setCancellationTarget(booking);
    setCancellationReason("");
  }

  async function submitPTCancellation(event) {
    event.preventDefault();

    const booking = cancellationTarget;
    const reason = cancellationReason.trim();

    if (!booking || reason.length < 3) {
      setPTNotice("Alasan pembatalan minimal 3 karakter.");
      return;
    }

    setIsCancelling(true);
    try {
      await requestSupabasePTBookingCancellation({
        bookingId: booking.id,
        reason,
      });
      dispatchMemberScheduleUpdated();

      const [bookings, membershipData] = await Promise.all([
        fetchMemberPTBookings(),
        fetchMemberMembershipData(),
      ]);

      setPTBookings(bookings);
      setPTEntitlement({ ptCredits: membershipData.ptCredits });
      setPTError("");
      setPTNotice(
        `Permintaan pembatalan ${booking.id} berhasil dikirim. PT Credits akan dikembalikan jika pembatalan disetujui Admin.`
      );
      setCancellationTarget(null);
      setCancellationReason("");
    } catch (error) {
      setPTNotice(error.message || "Permintaan pembatalan gagal diproses.");
    } finally {
      setIsCancelling(false);
    }
  }

  const statusLabels = {
    requested: "Menunggu konfirmasi",
    confirmed: "Dikonfirmasi",
    cancellation_requested: "Menunggu persetujuan Admin",
    cancelled: "Dibatalkan",
    completed: "Selesai",
    declined: "Ditolak",
  };

  return (
    <main className="min-h-screen bg-[#fbfbfa] text-[#202326]">
      <MemberHeader />
      <div className="mx-auto max-w-[1240px] px-5 pb-14 pt-7 sm:px-8 sm:pt-10 lg:px-10 lg:pt-12">
        <div className="mb-5 flex items-center gap-2 text-sm font-semibold text-[#737a80] sm:text-base">
          <Link to="/dashboard" className="transition hover:text-[#f56600]">Dashboard</Link>
          <span aria-hidden="true">›</span>
          <span className="text-[#f56600]">Jadwal Saya</span>
        </div>

        <section className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#f56600]">Aktivitas member</p>
            <h1 className="mt-2 text-3xl font-black leading-tight tracking-tight sm:text-4xl lg:text-5xl">Jadwal Saya</h1>
            <p className="mt-2.5 max-w-2xl text-sm leading-6 text-[#737a80] sm:mt-3 sm:text-lg sm:leading-7">Pantau jadwal sesi Personal Trainer dan reservasi kelas kamu di sini.</p>
          </div>
          <Link to="/jadwal" className="inline-flex min-h-11 w-fit items-center justify-center gap-2 rounded-full bg-[#ff6b00] px-5 py-3 text-sm font-extrabold text-white shadow-md shadow-[#ff6b00]/15 transition hover:bg-[#eb6000] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#ff6b00]/25">
            Cari kelas <Icon name="arrow" className="h-4 w-4" />
          </Link>
        </section>

        <div className="mt-6 flex flex-wrap items-center gap-2.5 rounded-2xl border border-[#e6e8eb] bg-white px-4 py-3.5 text-xs text-[#202326] shadow-[0_2px_10px_rgba(16,24,40,0.03)] sm:mt-7 sm:gap-3 sm:px-5 sm:text-sm">
          <span className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[#fff1e6] text-[#ff6b00]">
            <Icon name="calendar" className="h-4 w-4" />
          </span>
          <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
            <span className="inline-flex items-center rounded-full bg-[#f5f6f8] px-3 py-1 font-bold text-[#343b40]">
              {classLoading ? "Memuat kelas..." : `${activeClassReservations.length} reservasi kelas`}
            </span>
            <span className="inline-flex items-center rounded-full bg-[#f5f6f8] px-3 py-1 font-bold text-[#343b40]">
              {ptLoading ? "Memuat PT..." : `${ptBookings.length} booking PT`}
            </span>
            <span className="inline-flex items-center rounded-full bg-[#fff1e6] px-3 py-1 font-extrabold text-[#f56600]">
              {ptEntitlement.ptCredits} sesi PT tersisa
            </span>
          </div>
        </div>

        <section className="mt-6 rounded-[24px] border border-[#e4e5e5] bg-white p-5 shadow-[0_8px_28px_rgba(20,24,28,0.035)] sm:p-6" aria-label="Booking Personal Trainer">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-[#f56600]">Latihan personal</p>
              <h2 className="mt-1 text-xl font-black sm:text-2xl">Booking PT Saya</h2>
              <p className="mt-1 text-sm leading-6 text-[#737a80]">Booking langsung dikonfirmasi selama slot tersedia. Pembatalan Member memerlukan persetujuan Admin.</p>
            </div>
            <Link to="/book-pt" className="inline-flex w-fit items-center gap-2 rounded-full bg-[#ff6b00] px-4 py-2.5 text-sm font-extrabold text-white hover:bg-[#eb6100]">Cari PT <Icon name="arrow" className="h-4 w-4" /></Link>
          </div>
          {ptNotice && (
            <MemberNoticeCard tone="brand" className="mt-4" onDismiss={() => setPTNotice("")}>
              {ptNotice}
            </MemberNoticeCard>
          )}
          {ptError && (
            <MemberNoticeCard
              tone="danger"
              role="alert"
              className="mt-4"
              action={
                <button type="button" onClick={() => window.location.reload()} className="text-xs font-bold text-[#f56600] underline">
                  Muat ulang
                </button>
              }
            >
              {ptError}
            </MemberNoticeCard>
          )}
          {ptLoading ? (
            <div className="mt-4 rounded-xl border border-dashed border-[#dedfdf] bg-[#fcfcfb] px-4 py-8 text-center"><p className="text-sm font-semibold text-[#737a80]">Memuat booking PT...</p></div>
          ) : ptError && ptBookings.length === 0 ? (
            <MemberNoticeCard tone="danger" title="Data booking PT belum dapat dimuat" className="mt-4">
              Periksa koneksi lalu muat ulang halaman.
            </MemberNoticeCard>
          ) : ptBookings.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-[#dedfdf] bg-[#fcfcfb] px-4 py-8 text-center"><div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[#fff0e5] text-[#f56600]"><Icon name="dumbbell" /></div><p className="mt-3 text-sm font-bold text-[#34383b]">Belum ada booking PT</p><p className="mt-1 text-xs text-[#737a80]">Booking yang berhasil dibuat akan langsung muncul di sini.</p></div>
          ) : (
            <div className="mt-4 space-y-3">{ptBookings.map((booking) => {
              const statusTone =
                booking.status === "confirmed"
                  ? "active"
                  : booking.status === "requested" || booking.status === "cancellation_requested"
                    ? "brand"
                    : booking.status === "completed"
                      ? "darkMuted"
                      : "muted";
              return <article key={booking.id} className="grid gap-3 rounded-xl border border-[#e7e9eb] p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div>
                  <div className="flex flex-wrap items-center gap-2"><h3 className="font-extrabold text-[#263346]">{booking.type}</h3>{booking.status !== "confirmed" && <MemberStatusPill size="xs" tone={statusTone} label={statusLabels[booking.status] || booking.status} />}</div>
                  <p className="mt-1 text-xs text-[#8a97aa]">{booking.id} · {booking.trainerName || "PT/Coach"}</p>
                  <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-[#454b50]"><Icon name="calendar" className="h-4 w-4 text-[#f56600]" />{formatLongDate(booking.date)}</p>
                  <p className="mt-1 flex items-center gap-2 text-sm text-[#737a80]"><Icon name="clock" className="h-4 w-4" />{booking.startTime}–{booking.endTime}</p>
                  <p className="mt-1 text-xs text-[#737a80]">Lokasi: {booking.room || "Area Gym BugarHub"}</p>
                  {booking.cancellationReason && <p className="mt-2 rounded-xl bg-[#f5f6f8] px-3.5 py-2 text-xs leading-5 text-[#525860]">Alasan pembatalan: {booking.cancellationReason}</p>}
                  {booking.ptCreditRefunded && <p className="mt-2 text-xs font-semibold text-[#191c1e]">Sesi PT telah dikembalikan ke saldo.</p>}
                </div>
                <div className="flex flex-col items-start gap-2 sm:items-end">
                  {booking.status === "confirmed" && <button type="button" onClick={() => openPTCancellation(booking)} className="inline-flex min-h-10 items-center gap-2 rounded-full border border-[#e1e3e4] px-4 py-2 text-xs font-bold text-[#697077] transition hover:border-red-200 hover:bg-red-50 hover:text-red-600"><Icon name="close" className="h-4 w-4" />Ajukan pembatalan</button>}
                  {booking.status === "cancellation_requested" && <span className="text-xs font-semibold text-[#b85000]">Menunggu persetujuan Admin</span>}
                  {booking.status === "declined" && <span className="text-xs font-semibold text-[#5a6268]">Permintaan booking ditolak</span>}
                </div>
              </article>;
            })}</div>
          )}
        </section>

        <section className="mt-5 rounded-[24px] border border-[#e4e5e5] bg-white p-5 shadow-[0_8px_28px_rgba(20,24,28,0.035)] sm:p-6" aria-label="Kelas yang telah dipesan">
          <div className="flex flex-col justify-between gap-2 sm:flex-row sm:items-end">
            <div>
              <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-[#f56600]">Kelas grup</p>
              <h2 className="mt-1 text-xl font-black sm:text-2xl">Reservasi Kelas Saya</h2>
              <p className="mt-1 text-sm leading-6 text-[#737a80]">Riwayat kelas yang kamu pesan melalui jadwal kelas BugarHub.</p>
            </div>
            <Link to="/jadwal" className="inline-flex w-fit items-center gap-2 rounded-full border border-[#e1e3e4] px-4 py-2.5 text-sm font-bold text-[#697077] transition hover:border-[#ffbd94] hover:bg-[#fff8f3] hover:text-[#c95700]">Cari kelas <Icon name="arrow" className="h-4 w-4" /></Link>
          </div>

          {classNotice && (
            <MemberNoticeCard tone="success" className="mt-4" onDismiss={() => setClassNotice("")}>
              {classNotice}
            </MemberNoticeCard>
          )}
          {classError && (
            <MemberNoticeCard
              tone="danger"
              role="alert"
              className="mt-4"
              action={
                <button type="button" onClick={() => void refreshClassData()} className="text-xs font-bold text-[#f56600] underline">
                  Coba lagi
                </button>
              }
            >
              {classError}
            </MemberNoticeCard>
          )}

          {classLoading ? (
            <div className="mt-4 rounded-xl border border-dashed border-[#dedfdf] bg-[#fcfcfb] px-4 py-8 text-center"><p className="text-sm font-semibold text-[#737a80]">Memuat reservasi kelas...</p></div>
          ) : classError && classReservations.length === 0 ? (
            <MemberNoticeCard tone="danger" title="Reservasi kelas belum dapat dimuat" className="mt-4">
              Periksa koneksi internet, lalu coba lagi.
            </MemberNoticeCard>
          ) : classReservations.length === 0 ? (
            <div className="mt-4 rounded-xl border border-dashed border-[#dedfdf] bg-[#fcfcfb] px-4 py-8 text-center">
              <div className="mx-auto flex h-11 w-11 items-center justify-center rounded-xl bg-[#fff0e5] text-[#f56600]"><Icon name="calendar" /></div>
              <p className="mt-3 text-sm font-bold text-[#34383b]">Belum ada kelas yang dipesan</p>
              <p className="mt-1 text-xs text-[#737a80]">Reservasi kelas yang berhasil dibuat akan muncul di sini.</p>
              <Link to="/jadwal" className="mt-4 inline-flex items-center gap-2 rounded-full bg-[#ff6b00] px-5 py-2.5 text-sm font-extrabold text-white transition hover:bg-[#ed6100]">Lihat Jadwal Kelas <Icon name="arrow" className="h-4 w-4" /></Link>
            </div>
          ) : (
            <div className="mt-4 space-y-3">{classReservations.map((reservation) => {
              const isJoined = reservation.status === "joined";
              const canCancel = isJoined && reservation.hasClassDetails && reservation.dateISO >= getLocalDateISO() && !["cancelled", "completed"].includes(reservation.classStatus);
              return <article key={reservation.id} className="grid gap-4 rounded-xl border border-[#e7e9eb] p-4 sm:grid-cols-[minmax(0,1fr)_auto] sm:items-center">
                <div className="flex items-start gap-4">
                  <div className="flex h-12 w-12 shrink-0 items-center justify-center rounded-xl bg-[#fff0e5] text-[#f56600] sm:h-14 sm:w-14"><Icon name="dumbbell" className="h-6 w-6 sm:h-7 sm:w-7" /></div>
                  <div className="min-w-0 flex-1">
                    <div className="flex flex-wrap items-center gap-2">
                      <h3 className="text-lg font-black sm:text-xl">{reservation.className}</h3>
                      <MemberStatusPill
                        tone={isJoined ? "active" : "muted"}
                        size="sm"
                        label={isJoined ? "Dipesan" : "Dibatalkan"}
                      />
                    </div>
                    <p className="mt-1 text-xs text-[#8a97aa]">{reservation.trainerName || (reservation.hasClassDetails ? "Trainer BugarHub" : "Detail kelas tidak tersedia")}</p>
                    <p className="mt-2 flex items-center gap-2 text-sm font-semibold text-[#454b50]"><Icon name="calendar" className="h-4 w-4 text-[#f56600]" />{reservation.dateLabel}</p>
                    <div className="mt-2 flex flex-wrap gap-x-4 gap-y-2 text-sm text-[#737a80]">
                      <span className="inline-flex items-center gap-1.5"><Icon name="clock" className="h-4 w-4" />{reservation.time} · {reservation.duration}</span>
                      <span className="inline-flex items-center gap-1.5"><Icon name="pin" className="h-4 w-4" />{reservation.studio}</span>
                    </div>
                    {!reservation.hasClassDetails && <p className="mt-2 text-xs leading-5 text-amber-700">Detail kelas tidak dapat ditampilkan. Kelas mungkin sudah dibatalkan atau tidak lagi dipublikasikan.</p>}
                  </div>
                </div>
                <div className="flex flex-col items-start gap-2 sm:items-end">
                  {canCancel && <button type="button" onClick={() => void cancelReservation(reservation)} disabled={cancellingReservationId === reservation.id} className="inline-flex min-h-10 items-center justify-center gap-2 rounded-full border border-[#e1e3e4] px-4 py-2.5 text-sm font-bold text-[#697077] transition hover:border-red-200 hover:bg-red-50 hover:text-red-600 disabled:cursor-wait disabled:opacity-60"><Icon name="close" className="h-4 w-4" />{cancellingReservationId === reservation.id ? "Membatalkan..." : "Batalkan reservasi"}</button>}
                  {isJoined && !canCancel && <span className="text-xs font-semibold text-[#697077]">Reservasi aktif</span>}
                </div>
              </article>;
            })}</div>
          )}
        </section>
      </div>

      {cancellationTarget && (
        <div className="fixed inset-0 z-[100] flex items-center justify-center bg-[#172033]/45 p-4 backdrop-blur-[2px]" onMouseDown={(event) => { if (event.target === event.currentTarget) setCancellationTarget(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="member-cancel-title" className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl border border-[#e5e8eb] bg-white p-5 shadow-2xl sm:p-6">
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-extrabold uppercase tracking-[0.14em] text-[#f56600]">Booking PT</p>
                <h2 id="member-cancel-title" className="mt-1 text-xl font-black text-[#263346]">Ajukan pembatalan</h2>
                <p className="mt-1 text-sm leading-6 text-[#738095]">Pembatalan ini akan diajukan kepada Admin. PT Credits dikembalikan jika permintaan disetujui.</p>
              </div>
              <button type="button" onClick={() => setCancellationTarget(null)} className="rounded-lg px-2 py-1 text-xl text-[#7b8798] hover:bg-slate-100" aria-label="Tutup dialog">×</button>
            </div>
            <div className="mt-4 rounded-xl bg-[#f7f9fc] p-3 text-sm">
              <p className="font-bold text-[#263346]">{cancellationTarget.type}</p>
              <p className="mt-1 text-[#738095]">{formatLongDate(cancellationTarget.date)} · {cancellationTarget.startTime}–{cancellationTarget.endTime}</p>
              <p className="mt-1 text-xs text-[#8a97aa]">{cancellationTarget.trainerName || "PT/Coach"} · {cancellationTarget.id}</p>
            </div>
            <form className="mt-4" onSubmit={submitPTCancellation}>
              <label htmlFor="member-cancellation-reason" className="mb-2 block text-sm font-bold text-[#344155]">Alasan pembatalan</label>
              <textarea id="member-cancellation-reason" value={cancellationReason} onChange={(event) => setCancellationReason(event.target.value)} required minLength={3} rows={4} placeholder="Jelaskan alasan kamu ingin membatalkan sesi..." className="w-full resize-y rounded-xl border border-[#dce2e9] px-3 py-2.5 text-sm text-[#263346] outline-none transition placeholder:text-[#a0aaba] focus:border-[#ff6b00] focus:ring-4 focus:ring-[#ff6b00]/10" />
              <div className="mt-4 flex flex-col-reverse justify-end gap-2 sm:flex-row">
                <button type="button" onClick={() => setCancellationTarget(null)} className="rounded-xl border border-[#dce2e9] px-4 py-2.5 text-sm font-bold text-[#68778d] hover:bg-slate-50">Kembali</button>
                <button type="submit" disabled={cancellationReason.trim().length < 3 || isCancelling} className="rounded-xl bg-[#ff6b00] px-4 py-2.5 text-sm font-extrabold text-white transition hover:bg-[#e85f00] disabled:cursor-not-allowed disabled:opacity-50">{isCancelling ? "Mengirim..." : "Kirim permintaan"}</button>
              </div>
            </form>
          </section>
        </div>
      )}

      <footer className="rounded-t-[28px] bg-[#191c1e] px-5 py-8 text-white sm:px-8 lg:px-10">
        <div className="mx-auto flex max-w-[1240px] flex-col justify-between gap-3 sm:flex-row sm:items-center">
          <p className="text-sm font-extrabold">BugarHub <span className="font-medium text-white/55">· Move forward, one session at a time.</span></p>
          <p className="text-xs text-white/45">© 2026 BugarHub. Bergerak lebih kuat, setiap hari.</p>
        </div>
      </footer>
    </main>
  );
}
