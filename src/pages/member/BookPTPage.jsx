import { useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import Logo from "../../components/Logo";
import MemberHeader from "../../components/MemberHeader";
import SocialIcon from "../../components/SocialIcon";
import { MemberBadgeChip, MemberNoticeCard } from "../../components/MemberUi";
import { fetchMemberMembershipData } from "../../utils/membershipSupabaseData";
import { dispatchMemberScheduleUpdated } from "../../utils/memberNotificationData";
import {
  createSupabasePTBooking,
  fetchActiveTrainers,
  fetchAvailablePTSlots,
} from "../../utils/ptBookingSupabaseData";

function Icon({ name, className = "h-5 w-5" }) {
  const common = {
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    strokeWidth: 1.8,
    strokeLinecap: "round",
    strokeLinejoin: "round",
    className,
    "aria-hidden": true,
  };
  const shapes = {
    arrow: <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>,
    arrowUpRight: <path d="M7 17 17 7M8 7h9v9" />,
    chevron: <path d="m9 5 7 7-7 7" />,
    calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.2" /><path d="M7.5 3v4M16.5 3v4M3.5 9.5h17" /></>,
    star: <path d="m12 3 2.75 5.57 6.15.9-4.45 4.34 1.05 6.12L12 17.04l-5.5 2.89 1.05-6.12L3.1 9.47l6.15-.9L12 3Z" />,
    gift: <><rect x="3" y="9" width="18" height="12" rx="2" /><path d="M2 9h20V5H2v4ZM12 5v16M12 5H7.5a2.5 2.5 0 1 1 2.5-2.5V5ZM12 5h4.5A2.5 2.5 0 1 0 14 2.5V5Z" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3.5 2" /></>,
    person: <><circle cx="12" cy="8" r="3.4" /><path d="M5 20c.4-3.5 2.9-5.4 7-5.4s6.6 1.9 7 5.4" /></>,
    shield: <><path d="M12 3 19 6v5c0 4.6-3 7.8-7 10-4-2.2-7-5.4-7-10V6l7-3Z" /><path d="m9 12 2 2 4-4" /></>,
  };
  return <svg {...common}>{shapes[name] || shapes.arrow}</svg>;
}

function formatLongDate(value) {
  if (!value) return "Tanggal belum tersedia";
  return new Intl.DateTimeFormat("id-ID", {
    weekday: "long", day: "numeric", month: "long", year: "numeric",
  }).format(new Date(`${value}T12:00:00`));
}

function formatShortDate(value) {
  return new Intl.DateTimeFormat("id-ID", { day: "numeric", month: "short", year: "numeric" })
    .format(new Date(`${value}T12:00:00`));
}

function getTodayISO() {
  const now = new Date();
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}

function formatDateChip(value) {
  const date = new Date(`${value}T12:00:00`);
  if (value === getTodayISO()) {
    return { title: "Hari Ini", subtitle: formatShortDate(value) };
  }
  return {
    title: new Intl.DateTimeFormat("id-ID", { weekday: "short" }).format(date).replace(/\./g, ""),
    subtitle: new Intl.DateTimeFormat("id-ID", { day: "2-digit", month: "short" }).format(date),
  };
}

function getNextPTBookingDates(totalDays = 31) {
  const dates = [];

  for (let offset = 0; offset < totalDays; offset += 1) {
    const date = new Date();
    date.setHours(12, 0, 0, 0);
    date.setDate(date.getDate() + offset);
    dates.push(
      `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`
    );
  }

  return dates;
}

function BookPTPage() {
  const [coaches, setCoaches] = useState([]);
  const [isLoadingPage, setIsLoadingPage] = useState(true);
  const [pageError, setPageError] = useState("");
  const [entitlement, setEntitlement] = useState({
    membershipStatus: "inactive",
    ptCredits: 0,
  });
  const [availableSlots, setAvailableSlots] = useState([]);
  const [isLoadingSlots, setIsLoadingSlots] = useState(false);
  const [isBooking, setIsBooking] = useState(false);
  const [selectedCoach, setSelectedCoach] = useState(null);
  const [sessionDate, setSessionDate] = useState("");
  const [selectedSlotKey, setSelectedSlotKey] = useState("");
  const [bookingMessage, setBookingMessage] = useState("");
  const [bookingSuccess, setBookingSuccess] = useState(false);
  const [confirmedBooking, setConfirmedBooking] = useState(null);
  const [restriction, setRestriction] = useState(null);

  const dateOptions = useMemo(() => getNextPTBookingDates(31), []);
  const selectedSlot = availableSlots.find((slot) => slot.key === selectedSlotKey) || null;
  const timeOptions = availableSlots;

  useEffect(() => {
    let isMounted = true;

    async function loadPageData() {
      setIsLoadingPage(true);
      setPageError("");

      try {
        const [trainerData, memberData] = await Promise.all([
          fetchActiveTrainers(),
          fetchMemberMembershipData(),
        ]);

        if (!isMounted) return;

        setCoaches(trainerData);
        setEntitlement({
          membershipStatus: memberData.membershipStatus,
          ptCredits: memberData.ptCredits,
        });
      } catch (error) {
        if (isMounted) {
          setPageError(error.message || "Gagal memuat data Book PT.");
        }
      } finally {
        if (isMounted) setIsLoadingPage(false);
      }
    }

    loadPageData();
    return () => {
      isMounted = false;
    };
  }, []);

  useEffect(() => {
    if (!selectedCoach || !sessionDate) return undefined;

    let isCurrentRequest = true;

    async function loadSlots() {
      setIsLoadingSlots(true);
      setAvailableSlots([]);
      setSelectedSlotKey("");
      setBookingMessage("");

      try {
        const slots = await fetchAvailablePTSlots(selectedCoach.id, sessionDate);
        if (!isCurrentRequest) return;

        setAvailableSlots(slots);
        setSelectedSlotKey(slots[0]?.key || "");
      } catch (error) {
        if (isCurrentRequest) {
          setBookingMessage(error.message || "Gagal mengambil jadwal Trainer.");
        }
      } finally {
        if (isCurrentRequest) setIsLoadingSlots(false);
      }
    }

    loadSlots();
    return () => {
      isCurrentRequest = false;
    };
  }, [selectedCoach, sessionDate]);

  async function refreshMemberData() {
    const memberData = await fetchMemberMembershipData();
    setEntitlement({
      membershipStatus: memberData.membershipStatus,
      ptCredits: memberData.ptCredits,
    });
  }

  function openBooking(coach) {
    if (entitlement.membershipStatus !== "active") {
      setRestriction({
        title: "Akses booking terbatas",
        message: "Booking Personal Trainer hanya tersedia untuk member dengan membership aktif.",
        action: "Lihat membership",
        kind: "membership",
      });
      return;
    }

    if (entitlement.ptCredits < 1) {
      setRestriction({
        title: "Sesi PT tidak tersedia",
        message: "Saldo sesi PT kamu sudah habis. Tambahkan sesi PT sebelum membuat booking baru.",
        action: "Lihat pilihan paket",
        kind: "credits",
      });
      return;
    }

    setSelectedCoach(coach);
    setSessionDate(getTodayISO());
    setAvailableSlots([]);
    setSelectedSlotKey("");
    setBookingMessage("");
    setBookingSuccess(false);
    setConfirmedBooking(null);
  }

  function closeBooking() {
    setSelectedCoach(null);
    setSessionDate("");
    setAvailableSlots([]);
    setSelectedSlotKey("");
    setBookingMessage("");
    setBookingSuccess(false);
    setConfirmedBooking(null);
  }

  async function handleBookingSubmit(event) {
    event.preventDefault();

    if (!selectedCoach || !selectedSlot) {
      setBookingMessage("Pilih tanggal dan slot waktu yang tersedia.");
      return;
    }

    setIsBooking(true);
    setBookingMessage("");

    try {
      const booking = await createSupabasePTBooking({
        trainerId: selectedCoach.id,
        slot: selectedSlot,
        activity: selectedSlot.type || "Personal Training",
        location: selectedSlot.room || "Area Gym BugarHub",
        note: selectedSlot.note || null,
      });

      setConfirmedBooking(booking);
      dispatchMemberScheduleUpdated();
      setBookingMessage(
        `Booking berhasil dikonfirmasi untuk ${selectedCoach.name}. Satu sesi PT telah digunakan.`
      );
      setBookingSuccess(true);

      try {
        await refreshMemberData();
      } catch (refreshError) {
        console.error("Gagal memperbarui saldo PT setelah booking:", refreshError);
      }
    } catch (error) {
      setBookingMessage(error.message || "Booking belum berhasil disimpan.");

      try {
        await refreshMemberData();
      } catch (refreshError) {
        console.error("Gagal memperbarui data Member:", refreshError);
      }
    } finally {
      setIsBooking(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#fbfbfa] text-[#202326]">
      <MemberHeader />

      <div className="mx-auto max-w-[1440px] px-5 pb-12 pt-7 sm:px-8 sm:pt-10 lg:px-10 lg:pt-12 xl:px-14">
        <div className="mb-5 flex items-center gap-2 text-sm font-semibold text-[#737a80] sm:text-base">
          <Link to="/dashboard" className="transition hover:text-[#f56600]">Layanan</Link>
          <Icon name="chevron" className="h-4 w-4" />
          <span className="text-[#f56600]">Book PT</span>
        </div>

        <section className="flex flex-col justify-between gap-5 md:flex-row md:items-end">
          <div className="max-w-3xl">
            <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#f56600]">Latihan personal</p>
            <h1 className="mt-2 text-3xl font-black leading-tight tracking-tight sm:text-4xl lg:text-5xl">Booking Personal Trainer</h1>
            <p className="mt-3 max-w-3xl text-base leading-7 text-[#737a80] sm:text-lg sm:leading-8">Pilih coach sesuai target latihan dan jadwalkan sesi pada slot yang benar-benar tersedia.</p>
          </div>
          <MemberBadgeChip icon="clock" label="Slot sesi tersedia pukul 08.00–22.00" />
        </section>

        <section className="mt-6 grid gap-3 sm:grid-cols-2" aria-label="Status sesi PT">
          <article className="flex items-center gap-3.5 rounded-2xl border border-[#e6e8eb] bg-white p-4 shadow-[0_2px_10px_rgba(16,24,40,0.03)]">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#fff1e6] text-[#ff6b00]"><Icon name="shield" /></span>
            <div><p className="text-xs font-semibold text-[#737a80]">Status membership</p><p className={`mt-1 text-base font-extrabold ${isLoadingPage ? "text-[#737a80]" : entitlement.membershipStatus === "active" ? "text-[#f56600]" : "text-[#202326]"}`}>{isLoadingPage ? "Memuat..." : entitlement.membershipStatus === "active" ? "Aktif" : "Tidak aktif"}</p></div>
          </article>
          <article className="flex items-center gap-3.5 rounded-2xl border border-[#e6e8eb] bg-white p-4 shadow-[0_2px_10px_rgba(16,24,40,0.03)]">
            <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#fff1e6] text-[#ff6b00]"><Icon name="gift" /></span>
            <div><p className="text-xs font-semibold text-[#737a80]">Sesi PT tersedia</p><p className="mt-1 text-base font-extrabold text-[#202326]">{entitlement.ptCredits} sesi</p></div>
          </article>
        </section>

        {!isLoadingPage && entitlement.membershipStatus !== "active" && (
          <MemberNoticeCard tone="brand" icon="shield" title="Membership belum aktif" className="mt-4">
            Kamu masih bisa melihat profil trainer, tetapi booking PT memerlukan membership aktif.
          </MemberNoticeCard>
        )}
        {!isLoadingPage && entitlement.membershipStatus === "active" && entitlement.ptCredits < 1 && (
          <MemberNoticeCard tone="brand" icon="bolt" title="Saldo sesi PT kosong" className="mt-4">
            Kamu belum memiliki sesi PT yang dapat digunakan. Tambahkan sesi sebelum mengirim permintaan booking.
          </MemberNoticeCard>
        )}

        <section className="mt-8 grid gap-5 lg:mt-10 lg:grid-cols-2 xl:gap-6" aria-label="Daftar personal trainer">
          {isLoadingPage && (
            <div className="rounded-2xl border border-[#e4e5e5] bg-white p-6 text-sm text-[#687078] lg:col-span-2">
              Memuat daftar Trainer...
            </div>
          )}

          {!isLoadingPage && pageError && (
            <MemberNoticeCard tone="danger" role="alert" title="Daftar trainer gagal dimuat" className="lg:col-span-2">
              {pageError}
            </MemberNoticeCard>
          )}

          {!isLoadingPage && !pageError && coaches.length === 0 && (
            <div className="rounded-2xl border border-dashed border-[#dfe4e8] bg-white p-8 text-center lg:col-span-2">
              <p className="font-bold text-[#4c5660]">Belum ada Trainer aktif</p>
              <p className="mt-1 text-sm text-[#7b838a]">Daftar Trainer akan muncul di sini setelah tersedia di BugarHub.</p>
            </div>
          )}

          {!isLoadingPage && !pageError && coaches.map((coach) => (
            <article key={coach.id} className="group flex flex-col overflow-hidden rounded-[26px] border border-[#e4e5e5] bg-white shadow-[0_8px_28px_rgba(20,24,28,0.04)] transition duration-200 hover:-translate-y-0.5 hover:border-[#ffd0b1] hover:shadow-[0_14px_32px_rgba(20,24,28,0.08)] sm:flex-row">
              <div className="relative flex h-64 shrink-0 items-center justify-center overflow-hidden bg-[#f0efec] sm:h-auto sm:min-h-[270px] sm:w-[37%] lg:w-[40%]">
                {coach.image ? (
                  <img src={coach.image} alt={coach.name} className="h-full w-full object-cover object-center transition duration-300 group-hover:scale-[1.02]" />
                ) : (
                  <div className="flex h-full min-h-64 w-full items-center justify-center bg-[#fff1e7] text-5xl font-black text-[#f56600]">
                    {coach.name?.charAt(0)?.toUpperCase() || "T"}
                  </div>
                )}
                <div className="absolute bottom-3 left-3 rounded-full border border-white/70 bg-white/90 px-3 py-1.5 text-xs font-bold text-[#34383b] backdrop-blur">Personal Trainer</div>
              </div>
              <div className="flex min-w-0 flex-1 flex-col p-5 sm:p-6 lg:p-7">
                <div className="flex flex-wrap items-start justify-between gap-2.5">
                  <div className="min-w-0">
                    <p className="text-sm font-bold uppercase tracking-[0.1em] text-[#f56600]">{coach.focus}</p>
                    <h2 className="mt-1 text-2xl font-black tracking-tight sm:text-3xl">{coach.name}</h2>
                  </div>
                  <div className="inline-flex shrink-0 items-center gap-1.5 rounded-xl bg-[#fff5ed] px-2.5 py-2 text-xs font-extrabold text-[#24282b] sm:text-sm">
                    <Icon name="star" className="h-4 w-4 fill-[#ff9a24] text-[#ff9a24]" />
                    {coach.rating == null ? "Belum ada rating" : Number(coach.rating).toFixed(1)}
                  </div>
                </div>
                <p className="mt-3 text-sm leading-6 text-[#737a80] sm:text-base">{coach.bio}</p>
                <div className="mt-4 flex flex-wrap items-center gap-x-4 gap-y-2 text-sm font-semibold text-[#687078]">
                  <span className="inline-flex items-center gap-2">
                    <Icon name="person" className="h-4 w-4 text-[#f56600]" />
                    {coach.experienceYears > 0 ? `${coach.experienceYears} tahun pengalaman` : "Pengalaman belum dicatat"}
                  </span>
                </div>
                <div className="mt-3 text-xs font-semibold">
                  <span className="rounded-full bg-[#fff5ed] px-2.5 py-1 text-[#b94e00]">Pilih untuk melihat slot jadwal</span>
                </div>
                <button type="button" onClick={() => openBooking(coach)} disabled={isLoadingPage} className="mt-6 inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#ff6b00] px-5 py-3 text-sm font-extrabold text-white shadow-md shadow-[#ff6b00]/15 transition hover:-translate-y-0.5 hover:bg-[#ed6100] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#ff6b00]/25 active:translate-y-0 disabled:cursor-not-allowed disabled:opacity-60 sm:mt-auto sm:justify-between sm:text-base">
                  Jadwalkan Sesi <Icon name="arrow" className="h-5 w-5" />
                </button>
              </div>
            </article>
          ))}
        </section>

        <section className="mt-7 flex flex-col gap-4 rounded-[24px] border border-[#ff6b00] bg-[#fff5ed] p-5 sm:flex-row sm:items-center sm:gap-5 sm:p-6 lg:mt-8 lg:p-7">
          <div className="flex h-14 w-14 shrink-0 items-center justify-center rounded-2xl bg-[#ff6b00] text-white sm:h-16 sm:w-16"><Icon name="gift" className="h-7 w-7 sm:h-8 sm:w-8" /></div>
          <div><p className="text-xs font-extrabold uppercase tracking-[0.15em] text-[#f56600]">Membership & sesi latihan</p><h2 className="mt-1 text-lg font-extrabold leading-snug sm:text-xl">Membership aktif dan sesi PT adalah dua hal berbeda</h2><p className="mt-1 text-sm leading-6 text-[#737a80] sm:text-base">Pastikan membership aktif dan saldo sesi tersedia sebelum membuat booking.</p></div>
          <Link to="/membership" className="inline-flex shrink-0 items-center justify-center gap-2 rounded-full border border-[#ffc49e] bg-white px-5 py-3 text-sm font-bold text-[#c95700] transition hover:bg-[#ffeadb] sm:ml-auto">Lihat membership <Icon name="arrow" className="h-4 w-4" /></Link>
        </section>
      </div>

      <footer id="contact" className="rounded-t-[30px] bg-[#191c1e] text-white sm:rounded-t-[38px]">
        <div className="mx-auto grid max-w-[1440px] gap-8 px-5 py-9 sm:px-8 sm:py-11 lg:grid-cols-[1.3fr_1fr] lg:items-center lg:gap-12 lg:px-10 xl:px-14">
          <div><Logo tone="light" /><h2 className="mt-5 text-2xl font-black tracking-tight sm:text-3xl">Hubungi Admin &amp; Pendaftaran</h2><p className="mt-3 max-w-xl text-sm leading-6 text-white/65 sm:text-base sm:leading-7">Tanya membership, cek jadwal kelas, atau temukan teman latihan baru di kanal resmi BugarHub.</p></div>
          <div className="grid grid-cols-2 gap-3">{[["WhatsApp", "whatsapp"], ["Instagram", "instagram"], ["TikTok", "tiktok"], ["YouTube", "youtube"]].map(([label, iconKey]) => <a key={label} href="#contact" className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/[0.05] px-4 py-3 text-sm font-bold transition hover:border-[#ff6b00]/60 hover:bg-white/10 sm:text-base"><SocialIcon name={iconKey} className="h-4 w-4 shrink-0 text-[#ff6b00]" />{label}<Icon name="arrowUpRight" className="ml-auto h-4 w-4 text-white/45" /></a>)}</div>
        </div>
        <div className="mx-auto max-w-[1440px] border-t border-white/10 px-5 py-5 text-center text-xs text-white/45 sm:px-8 sm:text-sm lg:px-10 xl:px-14">© 2026 BugarHub. Bergerak lebih kuat, setiap hari.</div>
      </footer>

      {selectedCoach && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-[#111416]/60 px-3 py-4 backdrop-blur-sm sm:px-5 sm:py-6"
          role="presentation"
          onMouseDown={(event) => { if (event.target === event.currentTarget) closeBooking(); }}
        >
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="booking-title"
            className="flex max-h-[94vh] w-full max-w-3xl flex-col overflow-hidden rounded-[26px] bg-white shadow-2xl sm:max-h-[90vh] sm:rounded-[30px]"
          >
            <div className="flex shrink-0 items-start justify-between gap-4 border-b border-[#edf0f2] px-5 py-4 sm:px-7 sm:py-5">
              <div>
                <p className="text-[11px] font-extrabold uppercase tracking-[0.16em] text-[#f56600]">Booking Personal Trainer</p>
                <h2 id="booking-title" className="mt-1 text-xl font-black tracking-tight text-[#202326] sm:text-2xl">Jadwalkan Sesi</h2>
                <p className="mt-1 max-w-2xl text-xs leading-5 text-[#737a80] sm:text-sm sm:leading-6">Pilih tanggal dan jam sesi yang tersedia. Booking langsung dikonfirmasi selama slot dan sesi PT masih tersedia.</p>
              </div>
              <button type="button" onClick={closeBooking} aria-label="Tutup dialog" className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#e3e6e8] text-[#65707a] transition hover:bg-[#f7f8f9]">
                <Icon name="close" className="h-4 w-4" />
              </button>
            </div>

            {bookingSuccess ? (
              <div className="overflow-y-auto p-5 sm:p-7">
                <div className="rounded-2xl border border-[#eceeef] bg-white p-5 shadow-[0_2px_10px_rgba(16,24,40,0.03)] sm:p-6">
                  <div className="flex items-start gap-3.5">
                    <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full bg-[#f4f5f7] text-lg font-bold text-[#ff6b00]">✓</span>
                    <div>
                      <p className="text-lg font-bold text-[#191c1e]">Sesi berhasil dijadwalkan</p>
                      <p className="mt-1 text-sm leading-6 text-[#697077]">{bookingMessage}</p>
                      {confirmedBooking && <p className="mt-2.5 inline-flex rounded-full bg-[#f4f5f7] px-3.5 py-1.5 text-xs font-semibold text-[#191c1e] sm:text-sm">{formatLongDate(confirmedBooking.date)} · {confirmedBooking.startTime}–{confirmedBooking.endTime}</p>}
                    </div>
                  </div>
                  <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-end">
                    <button type="button" onClick={closeBooking} className="min-h-11 rounded-full bg-[#f4f5f7] px-5 text-sm font-semibold text-[#525860] transition hover:bg-[#e7e9ec] hover:text-[#191c1e]">Tutup</button>
                    <Link to="/jadwal-saya" onClick={closeBooking} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#ff6b00] px-5 text-sm font-bold text-white transition hover:bg-[#ed6100]">Lihat Jadwal Saya <Icon name="arrow" className="h-4 w-4" /></Link>
                  </div>
                </div>
              </div>
            ) : (
              <form onSubmit={handleBookingSubmit} className="flex min-h-0 flex-1 flex-col">
                <div className="min-h-0 flex-1 space-y-6 overflow-y-auto px-5 py-5 sm:px-7 sm:py-6">
                  <div className="flex items-center gap-3 rounded-2xl border border-[#f1e4da] bg-[#fff7f1] p-3 sm:gap-4 sm:p-4">
                    {selectedCoach.image ? (
                      <img src={selectedCoach.image} alt={selectedCoach.name} className="h-[76px] w-[76px] shrink-0 rounded-2xl object-cover sm:h-20 sm:w-20" />
                    ) : (
                      <div className="flex h-[76px] w-[76px] shrink-0 items-center justify-center rounded-2xl bg-[#ffe4d3] text-2xl font-black text-[#f56600] sm:h-20 sm:w-20">
                        {selectedCoach.name?.charAt(0)?.toUpperCase() || "T"}
                      </div>
                    )}
                    <div className="min-w-0 flex-1">
                      <h3 className="text-base font-black text-[#202326] sm:text-lg">{selectedCoach.name}</h3>
                      <p className="mt-0.5 text-sm text-[#687078]">{selectedCoach.focus}</p>
                      <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs font-semibold text-[#687078] sm:text-sm">
                        <span className="inline-flex items-center gap-1.5 text-[#36404a]"><Icon name="star" className="h-4 w-4 fill-[#ff9a24] text-[#ff9a24]" /> {selectedCoach.rating == null ? "Belum ada rating" : Number(selectedCoach.rating).toFixed(1)}</span>
                        <MemberBadgeChip icon="clock" label="Jadwal diperbarui otomatis" className="!py-1 !pl-1.5 !pr-3 !text-xs" />
                      </div>
                      <p className="mt-1.5 text-xs font-semibold text-[#b94e00]">Saldo sesi PT kamu: {entitlement.ptCredits} sesi</p>
                    </div>
                  </div>

                  <section aria-labelledby="pick-date-heading">
                    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                      <div>
                        <h3 id="pick-date-heading" className="text-sm font-extrabold text-[#202326] sm:text-base">Pilih Tanggal</h3>
                        <p className="mt-1 text-xs text-[#7b838a]">Pilih tanggal untuk memeriksa slot yang tersedia.</p>
                      </div>
                      <span className="text-xs font-medium text-[#7b838a]">Periode {dateOptions.length} hari</span>
                    </div>
                    <div className="flex snap-x gap-2 overflow-x-auto pb-1">
                      {dateOptions.map((date) => {
                        const chip = formatDateChip(date);
                        const isSelected = sessionDate === date;
                        return (
                          <button
                            key={date}
                            type="button"
                            aria-pressed={isSelected}
                            onClick={() => {
                              setSessionDate(date);
                              setSelectedSlotKey("");
                              setBookingMessage("");
                            }}
                            className={`flex min-w-[108px] snap-start flex-1 flex-col items-center justify-center rounded-full border px-4 py-2.5 text-center transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#ff6b00]/20 ${isSelected ? "border-[#ff6b00] bg-[#ff6b00] text-white shadow-sm shadow-[#ff6b00]/15" : "border-[#e0e4e7] bg-white text-[#56616b] hover:border-[#ffb98d] hover:bg-[#fff8f3]"}`}
                          >
                            <span className="text-sm font-extrabold">{chip.title}</span>
                            <span className={`mt-0.5 text-xs ${isSelected ? "text-white/85" : "text-[#858d94]"}`}>{chip.subtitle}</span>
                          </button>
                        );
                      })}
                    </div>
                  </section>

                  <section aria-labelledby="pick-time-heading">
                    <div className="mb-3 flex flex-wrap items-end justify-between gap-2">
                      <div>
                        <h3 id="pick-time-heading" className="text-sm font-extrabold text-[#202326] sm:text-base">Pilih Jam Sesi</h3>
                        <p className="mt-1 text-xs text-[#7b838a]">Pilih satu slot untuk sesi latihan personal.</p>
                      </div>
                      <span className="text-xs font-medium text-[#7b838a]">Durasi 60 menit / sesi</span>
                    </div>
                    {isLoadingSlots ? (
                      <div className="rounded-2xl border border-dashed border-[#dfe4e8] bg-[#f8fafb] px-4 py-8 text-center text-sm text-[#7b838a]">
                        Memeriksa ketersediaan jadwal...
                      </div>
                    ) : timeOptions.length > 0 ? (
                      <div className="grid grid-cols-1 gap-2 sm:grid-cols-2">
                        {timeOptions.map((slot) => {
                          const isSelected = selectedSlotKey === slot.key;
                          return (
                            <button
                              key={slot.key}
                              type="button"
                              aria-pressed={isSelected}
                              onClick={() => { setSelectedSlotKey(slot.key); setBookingMessage(""); }}
                              className={`flex min-h-12 items-center justify-between gap-3 rounded-full border px-4 py-3 text-sm font-bold transition focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#ff6b00]/20 ${isSelected ? "border-[#ff6b00] bg-[#fff3e9] text-[#c95600] shadow-sm" : "border-[#e1e5e8] bg-white text-[#2d3338] hover:border-[#ffb98d] hover:bg-[#fffaf6]"}`}
                            >
                              <span>{slot.startTime} – {slot.endTime}</span>
                              <span className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border text-xs ${isSelected ? "border-[#ff6b00] bg-[#ff6b00] text-white" : "border-[#cbd2d8] text-transparent"}`} aria-hidden="true">✓</span>
                            </button>
                          );
                        })}
                      </div>
                    ) : (
                      <div className="rounded-2xl border border-dashed border-[#dfe4e8] bg-[#f8fafb] px-4 py-8 text-center">
                        <p className="font-bold text-[#4c5660]">Belum ada slot pada tanggal ini</p>
                        <p className="mt-1 text-sm text-[#7b838a]">Pilih tanggal lain untuk melihat jadwal yang tersedia.</p>
                      </div>
                    )}
                  </section>

                  {selectedSlot && (
                    <div className="grid gap-2 rounded-2xl bg-[#f7f9fc] p-3.5 text-sm text-[#66758b] sm:grid-cols-2 sm:px-4">
                      <p><span className="font-semibold text-[#344155]">Tanggal:</span> {formatLongDate(selectedSlot.date)}</p>
                      <p><span className="font-semibold text-[#344155]">Lokasi:</span> {selectedSlot.room}</p>
                      {selectedSlot.note && <p className="sm:col-span-2">{selectedSlot.note}</p>}
                    </div>
                  )}
                  {bookingMessage && (
                    <MemberNoticeCard tone="brand" role="alert" compact>
                      {bookingMessage}
                    </MemberNoticeCard>
                  )}
                </div>

                <div className="flex shrink-0 flex-col gap-3 border-t border-[#edf0f2] bg-white px-5 py-4 sm:flex-row sm:items-center sm:justify-between sm:px-7">
                  <div className="min-w-0">
                    <p className="text-sm font-extrabold text-[#202326]">{selectedSlot ? "1 Sesi Terpilih" : "Belum ada sesi terpilih"}{selectedSlot && <span className="ml-1 font-semibold text-[#667078]">({selectedSlot.startTime} – {selectedSlot.endTime})</span>}</p>
                    <p className="mt-1 truncate text-xs text-[#7b838a]">{selectedSlot ? `${formatLongDate(selectedSlot.date)} · ${selectedSlot.room}` : "Pilih tanggal dan jam sesi terlebih dahulu."}</p>
                  </div>
                  <div className="flex shrink-0 flex-col-reverse gap-2 sm:flex-row">
                    <button type="button" onClick={closeBooking} className="min-h-11 rounded-full border border-[#e1e3e4] px-5 text-sm font-bold text-[#555d63] transition hover:bg-[#f7f7f5]">Tutup</button>
                    <button type="submit" disabled={!selectedSlot || isBooking || isLoadingSlots || entitlement.ptCredits < 1 || entitlement.membershipStatus !== "active"} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-full bg-[#ff6b00] px-5 text-sm font-extrabold text-white shadow-sm shadow-[#ff6b00]/15 transition hover:bg-[#ed6100] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#ff6b00]/20 disabled:cursor-not-allowed disabled:bg-[#f5b184]">{isBooking ? "Menyimpan Booking..." : "Konfirmasi & Lanjut Booking"} <Icon name="arrow" className="h-4 w-4" /></button>
                  </div>
                </div>
              </form>
            )}
          </section>
        </div>
      )}

      {restriction && (
        <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#111416]/60 px-4 py-6 backdrop-blur-sm" role="presentation" onMouseDown={(event) => { if (event.target === event.currentTarget) setRestriction(null); }}>
          <section role="dialog" aria-modal="true" aria-labelledby="booking-restriction-title" className="w-full max-w-md rounded-[24px] bg-white p-6 text-center shadow-2xl sm:p-7">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-2xl bg-[#fff1e7] text-[#f56600]"><Icon name={restriction.kind === "schedule" ? "calendar" : "shield"} className="h-7 w-7" /></div>
            <h2 id="booking-restriction-title" className="mt-4 text-xl font-black text-[#202326]">{restriction.title}</h2>
            <p className="mt-2 text-sm leading-6 text-[#737a80]">{restriction.message}</p>
            <div className="mt-5 flex flex-col-reverse gap-2 sm:flex-row sm:justify-center"><button type="button" onClick={() => setRestriction(null)} className="min-h-11 rounded-full border border-[#e1e3e4] px-5 text-sm font-bold text-[#555d63] hover:bg-[#f7f7f5]">Tutup</button>{restriction.kind !== "schedule" && <Link to="/dashboard" onClick={() => setRestriction(null)} className="inline-flex min-h-11 items-center justify-center rounded-full bg-[#ff6b00] px-5 text-sm font-extrabold text-white hover:bg-[#ed6100]">{restriction.action}</Link>}</div>
          </section>
        </div>
      )}
    </main>
  );
}

export default BookPTPage;
