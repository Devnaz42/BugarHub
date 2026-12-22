import { useCallback, useEffect, useMemo, useState } from "react";
import { Link, Navigate, useNavigate, useSearchParams } from "react-router-dom";
import MemberHeader from "../../components/MemberHeader";
import Logo from "../../components/Logo";
import SocialIcon from "../../components/SocialIcon";
import { MemberNoticeCard, MemberStatusPill } from "../../components/MemberUi";
import { readDemoMember } from "../../utils/demoData";
import { getMemberPTEntitlement, MEMBER_PT_ENTITLEMENT_UPDATED_EVENT } from "../../utils/ptBookingData";
import {
  createMembershipCheckoutDraft,
  readMembershipCheckoutDraft,
  saveMembershipCheckoutDraft,
  getMembershipPlan,
  getMembershipPurchaseSummary,
  MEMBERSHIP_UPDATED_EVENT,
  rupiah,
} from "../../utils/membershipPurchaseData";
import {
  fetchMembershipCatalog,
  fetchMemberMembershipData,
  getMembershipPurchaseSummaryFromCatalog,
  createMembershipOrder,
  fetchMembershipOrder,
  chargeMidtransOrder,
} from "../../utils/membershipSupabaseData";
import MembershipOrderStatus from "../../components/MembershipOrderStatus";
import PaymentChannelDropdown from "../../components/PaymentChannelDropdown";
import PendingPaymentNotice from "../../components/PendingPaymentNotice";


const paymentChannelOptions = [
  {
    id: "BCA",
    midtransChannel: "bca",
    coreApiSupported: true,
    name: "Bank BCA",
    category: "va",
    categoryLabel: "Virtual Account",
    subtitle: "BCA Virtual Account",
    instructions: [
      "Buka aplikasi myBCA, BCA mobile, atau ATM BCA.",
      "Pilih menu Transfer > BCA Virtual Account.",
      "Masukkan nomor Virtual Account di atas dan periksa total tagihan.",
      "Konfirmasi pembayaran hingga transaksi berhasil.",
    ],
  },
  {
    id: "Mandiri",
    midtransChannel: "mandiri",
    coreApiSupported: true,
    name: "Bank Mandiri",
    category: "va",
    categoryLabel: "Virtual Account",
    subtitle: "Mandiri Bill Payment (Kode Perusahaan & Kode Bayar)",
    instructions: [
      "Buka aplikasi Livin' by Mandiri atau ATM Mandiri.",
      "Pilih menu Bayar > Multipayment, lalu masukkan Kode Perusahaan (Biller Code) dan Kode Bayar.",
      "Periksa detail tagihan BugarHub dan konfirmasi pembayaran.",
    ],
  },
  {
    id: "BRI",
    midtransChannel: "bri",
    coreApiSupported: true,
    name: "Bank BRI",
    category: "va",
    categoryLabel: "Virtual Account",
    subtitle: "BRI Virtual Account (BRIVA)",
    instructions: [
      "Buka aplikasi BRImo atau ATM BRI.",
      "Pilih menu Pembayaran > BRIVA.",
      "Masukkan nomor Virtual Account di atas dan selesaikan pembayaran.",
    ],
  },
  {
    id: "BNI",
    midtransChannel: "bni",
    coreApiSupported: true,
    name: "Bank BNI",
    category: "va",
    categoryLabel: "Virtual Account",
    subtitle: "BNI Virtual Account",
    instructions: [
      "Buka aplikasi wondr / BNI Mobile Banking atau ATM BNI.",
      "Pilih menu Transfer > Virtual Account Billing.",
      "Masukkan nomor Virtual Account di atas dan konfirmasi pembayaran.",
    ],
  },
  {
    id: "Permata",
    midtransChannel: "permata",
    coreApiSupported: true,
    name: "Bank Permata",
    category: "va",
    categoryLabel: "Virtual Account",
    subtitle: "Permata Virtual Account",
    instructions: [
      "Buka aplikasi PermataMobile X atau ATM Permata.",
      "Pilih menu Bayar Tagihan > Virtual Account.",
      "Masukkan nomor Virtual Account di atas dan konfirmasi pembayaran.",
    ],
  },
  {
    id: "CIMB",
    midtransChannel: "cimb",
    coreApiSupported: true,
    name: "CIMB Niaga",
    category: "va",
    categoryLabel: "Virtual Account",
    subtitle: "CIMB Niaga Virtual Account",
    instructions: [
      "Buka aplikasi OCTO Mobile atau ATM CIMB Niaga.",
      "Pilih menu Transfer > Rekening Ponsel / Virtual Account.",
      "Masukkan nomor Virtual Account di atas dan konfirmasi pembayaran.",
    ],
  },
  {
    id: "BSI",
    midtransChannel: "bsi",
    coreApiSupported: false,
    name: "Bank BSI",
    category: "va",
    categoryLabel: "Butuh Aktivasi Midtrans",
    subtitle: "Perlu aktivasi khusus merchant Midtrans / gunakan QRIS",
    instructions: [
      "Channel Bank BSI memerlukan aktivasi khusus pada akun merchant Midtrans.",
      "Untuk pembayaran instan dari BSI Mobile, gunakan metode QRIS atau pilih bank VA lain.",
    ],
  },
  {
    id: "Danamon",
    midtransChannel: "danamon",
    coreApiSupported: false,
    name: "Bank Danamon",
    category: "va",
    categoryLabel: "Butuh Aktivasi Midtrans",
    subtitle: "Perlu aktivasi khusus merchant Midtrans / gunakan QRIS",
    instructions: [
      "Channel Bank Danamon memerlukan aktivasi khusus pada akun merchant Midtrans.",
      "Untuk pembayaran instan dari D-Bank PRO, gunakan metode QRIS atau pilih bank VA lain.",
    ],
  },
  {
    id: "GoPay",
    midtransChannel: "gopay",
    coreApiSupported: true,
    name: "GoPay",
    category: "ewallet",
    categoryLabel: "E-Wallet",
    subtitle: "Bayar via aplikasi Gojek / scan QR GoPay",
    instructions: [
      "Klik tombol Buka Aplikasi GoPay / Gojek (di HP) atau pindai QR Code GoPay yang muncul.",
      "Periksa nominal tagihan BugarHub di layar konfirmasi GoPay.",
      "Masukkan PIN GoPay untuk menyelesaikan pembayaran.",
    ],
  },
  {
    id: "ShopeePay",
    midtransChannel: "shopeepay",
    coreApiSupported: true,
    name: "ShopeePay",
    category: "ewallet",
    categoryLabel: "E-Wallet",
    subtitle: "Bayar via aplikasi Shopee / ShopeePay",
    instructions: [
      "Klik tombol Buka Aplikasi ShopeePay yang muncul setelah tagihan dibuat.",
      "Konfirmasi nominal pembayaran BugarHub di aplikasi Shopee.",
      "Masukkan PIN ShopeePay untuk menyelesaikan pembayaran.",
    ],
  },
  {
    id: "OVO",
    midtransChannel: "ovo",
    coreApiSupported: false,
    name: "OVO",
    category: "ewallet",
    categoryLabel: "Butuh Aktivasi Midtrans",
    subtitle: "Memerlukan aktivasi khusus atau gunakan QRIS",
    instructions: [
      "Channel OVO langsung di Core API memerlukan aktivasi khusus pada merchant Midtrans.",
      "Kamu tetap bisa membayar lewat OVO dengan memilih metode QRIS.",
    ],
  },
  {
    id: "DANA",
    midtransChannel: "dana",
    coreApiSupported: false,
    name: "DANA",
    category: "ewallet",
    categoryLabel: "Butuh Aktivasi Midtrans",
    subtitle: "Memerlukan aktivasi khusus atau gunakan QRIS",
    instructions: [
      "Channel DANA langsung di Core API memerlukan aktivasi khusus pada merchant Midtrans.",
      "Kamu tetap bisa membayar lewat DANA dengan memilih metode QRIS.",
    ],
  },
];

function Icon({ name, className = "h-5 w-5" }) {
  const paths = {
    arrow: <><path d="M5 12h14" /><path d="m13 6 6 6-6 6" /></>,
    arrowUpRight: <path d="M7 17 17 7M8 7h9v9" />,
    back: <><path d="M19 12H5" /><path d="m12 19-7-7 7-7" /></>,
    close: <><path d="m6 6 12 12M18 6 6 18" /></>,
    token: <><path d="m13 2-9 12h7l-1 8 10-13h-7l0-7Z" /></>,
    calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.2" /><path d="M7.5 3v4M16.5 3v4M3.5 9.5h17" /></>,
    card: <><rect x="3" y="5" width="18" height="14" rx="2" /><path d="M3 10h18M7 15h4" /></>,
    bank: <><path d="m3 9 9-6 9 6M5 10v8M9.5 10v8M14.5 10v8M19 10v8M3 21h18M2 18h20" /></>,
    check: <path d="m5 12 4 4L19 6" />,
    crown: <><path d="m3 8 5 4 4-7 4 7 5-4-2 12H5L3 8Z" /><path d="M5 16h14" /></>,
    dumbbell: <><path d="M4 9v6M8 6v12M16 6v12M20 9v6M8 12h8" /></>,
    shield: <><path d="M12 3 19 6v5c0 4.5-2.8 7.7-7 10-4.2-2.3-7-5.5-7-10V6l7-3Z" /><path d="m9 12 2 2 4-4" /></>,
    clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
    copy: <><rect x="8" y="8" width="12" height="12" rx="2" /><path d="M16 8V5a2 2 0 0 0-2-2H5a2 2 0 0 0-2 2v9a2 2 0 0 0 2 2h3" /></>,
    gift: <><rect x="3" y="9" width="18" height="12" rx="2" /><path d="M2 9h20v4H2zM12 9v12M12 9H7.5a2.5 2.5 0 1 1 2.5-2.5V9ZM12 9h4.5A2.5 2.5 0 1 0 14 6.5V9Z" /></>,
    star: <path d="m12 3 2.8 5.7 6.2.9-4.5 4.4 1.1 6.2-5.6-3-5.6 3 1.1-6.2L3 9.6l6.2-.9L12 3Z" />,
    qr: <><rect x="3" y="3" width="7" height="7" rx="1" /><rect x="14" y="3" width="7" height="7" rx="1" /><rect x="3" y="14" width="7" height="7" rx="1" /><path d="M14 14h3v3h-3zM20 14v3M14 20h4M20 20v.01" /></>,
  };
  return <svg aria-hidden="true" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className}>{paths[name] || paths.check}</svg>;
}

function Money({ value, className = "" }) {
  return <span className={className}>{rupiah(value)}</span>;
}

function MembershipFooter() {
  return (
    <footer className="mt-12 rounded-t-[30px] bg-[#111827] text-white sm:mt-16 sm:rounded-t-[36px]">
      <div className="mx-auto flex max-w-[1180px] flex-col gap-6 px-5 py-8 sm:px-8 sm:py-10 lg:flex-row lg:items-end lg:justify-between">
        <div>
          <Logo tone="light" />
          <h2 className="mt-5 text-xl font-extrabold sm:text-2xl">Hubungi Admin &amp; Pendaftaran</h2>
          <p className="mt-2 max-w-xl text-sm leading-6 text-white/65">Tanya membership, cek jadwal kelas, atau temukan teman latihan baru di kanal resmi BugarHub.</p>
        </div>
        <div className="grid grid-cols-2 gap-2 text-sm font-semibold sm:min-w-[380px]">
          {[["whatsapp", "WhatsApp"], ["instagram", "Instagram"], ["tiktok", "TikTok"], ["youtube", "YouTube"]].map(([iconKey, label]) => (
            <span key={label} className="inline-flex items-center gap-2 rounded-full border border-white/10 bg-white/5 px-4 py-2.5"><SocialIcon name={iconKey} className="h-4 w-4 shrink-0 text-[#ff6b00]" />{label}<Icon name="arrowUpRight" className="ml-auto h-4 w-4 text-white/45" /></span>
          ))}
        </div>
      </div>
      <p className="pb-5 text-center text-xs text-white/45">© 2026 BugarHub. Bergerak lebih kuat, setiap hari.</p>
    </footer>
  );
}

function MembershipShell({ children, compact = false }) {
  return (
    <div className="min-h-screen bg-[#f7f8fa] text-[#18212f]">
      <MemberHeader />
      <main className={`mx-auto max-w-[1180px] px-4 py-6 sm:px-7 sm:py-9 lg:px-8 ${compact ? "min-h-[68vh]" : "min-h-[58vh]"}`}>
        {children}
      </main>
      <MembershipFooter />
    </div>
  );
}

function Breadcrumb({ current, onBack, layananTo = "/dashboard" }) {
  return (
    <div className="mb-5 flex flex-wrap items-center gap-2 text-xs font-medium text-[#7d8794] sm:text-sm">
      {onBack ? <button type="button" onClick={onBack} className="inline-flex items-center gap-2 transition hover:text-[#f56600]"><Icon name="back" className="h-4 w-4" /> Kembali</button> : <Link to="/dashboard" className="transition hover:text-[#f56600]">Dashboard</Link>}
      <span aria-hidden="true">›</span>
      {onBack ? <Link to="/membership" className="hover:text-[#f56600]">Membership &amp; Token PT</Link> : <Link to={layananTo} className="transition hover:text-[#f56600]">Layanan</Link>}
      {!onBack && <><span aria-hidden="true">›</span><span className="text-[#f56600]">{current}</span></>}
      {onBack && <><span aria-hidden="true">›</span><span className="text-[#f56600]">{current}</span></>}
    </div>
  );
}

function getSelectionDraft(member, membershipActive) {
  const existing = readMembershipCheckoutDraft(member);
  // Preserve an in-progress checkout. Payment validation runs again before completion.
  if (existing && existing.status === "payment_pending") return existing;

  if (existing?.status === "selecting") {
    // Plans and token packs are selected independently. Older drafts that used a purchase
    // mode are normalized to the new selection model.
    const planId = existing.planId || null;
    const tokenPackId = membershipActive || planId ? existing.tokenPackId || null : null;
    return {
      ...existing,
      planId,
      tokenPackId,
      purchaseType: planId ? "membership" : membershipActive ? "tokens" : "membership",
      promoCode: planId ? existing.promoCode || "" : "",
      promoDiscount: planId ? Number(existing.promoDiscount) || 0 : 0,
      promoApplied: Boolean(planId && existing.promoApplied),
    };
  }

  // Start with no items selected; the member chooses packages and token packs directly.
  return createMembershipCheckoutDraft(member, {
    planId: null,
    purchaseType: membershipActive ? "tokens" : "membership",
    tokenPackId: null,
  });
}

export function MembershipPage() {
  // Identitas ini sementara masih digunakan untuk draft checkout lokal.
  const member = useMemo(() => readDemoMember(), []);

  const [catalog, setCatalog] = useState({
    membershipPlans: [],
    ptTokenPacks: [],
  });

  const [entitlement, setEntitlement] = useState({
    membershipStatus: "inactive",
    ptCredits: 0,
  });

  const [draft, setDraft] = useState(() =>
    getSelectionDraft(
      member,
      getMemberPTEntitlement(member).membershipStatus === "active"
    )
  );

  const [activeMembership, setActiveMembership] = useState(null);
  const [dataLoading, setDataLoading] = useState(true);
  const [dataError, setDataError] = useState("");
  const [selectionNotice, setSelectionNotice] = useState("");

  const navigate = useNavigate();

  const summary = getMembershipPurchaseSummaryFromCatalog(
    draft,
    catalog
  );

  const membershipActive =
    entitlement.membershipStatus === "active";

  const tokenOnlySelection =
    membershipActive && !draft.planId && Boolean(draft.tokenPackId);

  const canContinue =
    !dataLoading &&
    !dataError &&
    summary.total > 0 &&
    (membershipActive
      ? Boolean(draft.planId || draft.tokenPackId)
      : Boolean(draft.planId));

useEffect(() => {
  let isMounted = true;

  function applyMemberData(nextMemberData) {
    setEntitlement({
      membershipStatus: nextMemberData.membershipStatus,
      ptCredits: nextMemberData.ptCredits,
    });

    setActiveMembership(nextMemberData.activeMembership);

    // Member nonaktif tidak boleh mempertahankan pilihan token-only.
    if (nextMemberData.membershipStatus !== "active") {
      setDraft((current) => {
        if (current.planId || !current.tokenPackId) {
          return current;
        }

        const next = {
          ...current,
          purchaseType: "membership",
          tokenPackId: null,
          status: "selecting",
          receipt: null,
        };

        saveMembershipCheckoutDraft(member, next);
        return next;
      });
    }
  }

  async function loadInitialData() {
    setDataLoading(true);
    setDataError("");

    try {
      const [nextCatalog, nextMemberData] = await Promise.all([
        fetchMembershipCatalog(),
        fetchMemberMembershipData(),
      ]);

      if (!isMounted) return;

      setCatalog(nextCatalog);
      applyMemberData(nextMemberData);
    } catch (error) {
      if (!isMounted) return;

      console.error("Membership data error:", error);
      setDataError(
        error.message || "Gagal mengambil data Membership."
      );
    } finally {
      if (isMounted) {
        setDataLoading(false);
      }
    }
  }

  async function refreshMemberData() {
    try {
      const nextMemberData = await fetchMemberMembershipData();

      if (!isMounted) return;

      applyMemberData(nextMemberData);
      setDataError("");
    } catch (error) {
      if (!isMounted) return;

      console.error("Membership refresh error:", error);
      setDataError(error.message);
    }
  }

  loadInitialData();

  const handleRefresh = () => {
    refreshMemberData();
  };

  window.addEventListener(
    MEMBER_PT_ENTITLEMENT_UPDATED_EVENT,
    handleRefresh
  );

  window.addEventListener(
    MEMBERSHIP_UPDATED_EVENT,
    handleRefresh
  );

  window.addEventListener("storage", handleRefresh);

  return () => {
    isMounted = false;

    window.removeEventListener(
      MEMBER_PT_ENTITLEMENT_UPDATED_EVENT,
      handleRefresh
    );

    window.removeEventListener(
      MEMBERSHIP_UPDATED_EVENT,
      handleRefresh
    );

    window.removeEventListener("storage", handleRefresh);
  };
}, [member]);

  function updateDraft(changes) {
    const next = {
      ...draft,
      ...changes,
      status: "selecting",
      supabaseOrderId: null,
      supabaseOrderTotal: null,
      supabaseOrderLabel: null,
      receipt: null,
    };
    if (next.planId) {
      next.purchaseType = "membership";
    } else {
      next.purchaseType = membershipActive ? "tokens" : "membership";
      if (!membershipActive) next.tokenPackId = null;
    }
    if (Object.hasOwn(changes, "planId")) {
      next.promoCode = "";
      next.promoDiscount = 0;
      next.promoApplied = false;
    }
    setDraft(next);
    saveMembershipCheckoutDraft(member, next);
    setSelectionNotice("");
  }

  function selectMembershipPlan(planId) {
    const nextPlanId = draft.planId === planId ? null : planId;
    updateDraft({
      planId: nextPlanId,
      // Non-active members must keep a plan selected before they can select token packs.
      ...(!membershipActive && !nextPlanId ? { tokenPackId: null } : {}),
    });
  }

  function selectTokenPack(packId) {
    if (!membershipActive && !draft.planId) {
      setSelectionNotice("Pilih paket membership terlebih dahulu agar Token PT dapat dibeli bersama paket tersebut.");
      return;
    }
    updateDraft({ tokenPackId: draft.tokenPackId === packId ? null : packId });
  }

  function continueToPayment() {
    if (!draft.planId && !draft.tokenPackId) {
      setSelectionNotice("Pilih paket membership dan/atau paket Token PT terlebih dahulu.");
      return;
    }
    if (!membershipActive && !draft.planId) {
      setSelectionNotice("Membership tidak aktif atau sudah berakhir. Pilih paket membership terlebih dahulu sebelum membeli Token PT.");
      return;
    }
    const nextType = draft.planId ? "membership" : "tokens";
    const next = {
      ...draft,
      purchaseType: nextType,
      status: "payment_pending",
      supabaseOrderId: null,
      supabaseOrderTotal: null,
      supabaseOrderLabel: null,
      receipt: null,
    };
    saveMembershipCheckoutDraft(member, next);
    navigate("/membership/payment");
  }

  return (
    <MembershipShell>
      <Breadcrumb current="Membership & Token PT" />
      {dataLoading && (
    <div className="mt-4 rounded-xl bg-white p-4 text-sm text-[#64748b]">
      Memuat data Membership dari server...
    </div>
  )}

  {dataError && (
    <MemberNoticeCard tone="danger" role="alert" title="Gagal memuat data Membership" className="mt-4">
      {dataError}
    </MemberNoticeCard>
  )}
      <div className="flex flex-col justify-between gap-4 md:flex-row md:items-end">
        <div>
          <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#f56600]">Membership &amp; token latihan</p>
          <h1 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">Pilih Paket &amp; Token PT</h1>
          <p className="mt-2 max-w-2xl text-sm leading-6 text-[#748092] sm:text-base">Atur akses gym dan saldo sesi Personal Trainer sesuai kebutuhan latihanmu.</p>
        </div>
        <MemberStatusPill
          icon={membershipActive ? "shield" : undefined}
          size="md"
          tone={membershipActive ? "active" : "muted"}
          label={`Membership ${membershipActive ? "Aktif" : "Nonaktif"}`}
        />
      </div>

      <section className="mt-6 flex flex-col gap-3 rounded-2xl bg-[#ff6b00] p-4 text-white shadow-sm sm:flex-row sm:items-center sm:justify-between sm:px-6 sm:py-5">
        <div className="flex items-center gap-3">
          <span className="flex h-12 w-12 items-center justify-center rounded-xl bg-white/15"><Icon name="token" className="h-6 w-6" /></span>
          <div><p className="text-xs font-semibold text-white/75">Saldo Token PT</p><p className="mt-0.5 text-xl font-black">{entitlement.ptCredits} Sesi</p></div>
        </div>
        <div className="text-sm font-medium text-white/90">
          {activeMembership?.planName ? `Paket saat ini: ${activeMembership.planName}` : membershipActive ? "Membership aktif · token dapat dibeli secara terpisah." : "Pilih paket membership untuk mengaktifkan layanan dan membeli token PT."}
        </div>
      </section>

      <PendingPaymentNotice member={member} className="mt-5" />


      {!membershipActive && (
        <MemberNoticeCard tone="brand" icon="info" className="mt-6">
          Membership harus aktif untuk membeli Token PT saja. Pilih paket membership di bawah; setelah paket dipilih, kamu juga boleh menambahkan Token PT dalam transaksi yang sama.
        </MemberNoticeCard>
      )}

      {tokenOnlySelection && (
        <MemberNoticeCard tone="success" icon="check" className="mt-5">
          Pembelian ini hanya menambah saldo Token PT. Paket dan masa berlaku membership tidak akan berubah.
        </MemberNoticeCard>
      )}

      <section className="mt-8">
        <div className="mb-4 flex flex-wrap items-end justify-between gap-2">
          <div><h2 className="text-xl font-extrabold sm:text-2xl">Token PT</h2><p className="mt-1 text-sm text-[#7c8796]">Pilih token tambahan untuk menambah sesi latihan.</p></div>
          {draft.tokenPackId && <button type="button" onClick={() => updateDraft({ tokenPackId: null })} className="text-xs font-bold text-[#f56600] hover:underline">Batalkan pilihan token</button>}
        </div>
        {!membershipActive && !draft.planId && <p className="mb-3 text-xs text-[#9a5b2d]">Paket token akan tersedia setelah kamu memilih paket membership.</p>}
        <div className="grid gap-3 sm:grid-cols-3">
          {catalog.ptTokenPacks.map((pack) => {
            const selected = draft.tokenPackId === pack.id;
            const tokenLocked = !membershipActive && !draft.planId;
            return (
              <button key={pack.id} type="button" disabled={tokenLocked} aria-pressed={selected} onClick={() => selectTokenPack(pack.id)} className={`relative rounded-2xl border bg-white p-4 text-left transition ${tokenLocked ? "cursor-not-allowed border-[#e1e6eb] opacity-50" : "hover:-translate-y-0.5 hover:shadow-md"} ${selected ? "border-2 border-[#ff6b00] bg-[#fff7f0]" : pack.featured ? "border-[#ffb77e]" : "border-[#e1e6eb]"}`}>
                {pack.featured && <span className="absolute right-3 top-3 rounded-full bg-[#fff0e5] px-2.5 py-1 text-[10px] font-extrabold text-[#f56600]">Popular</span>}
                <Icon name="token" className="h-5 w-5 text-[#ff6b00]" />
                <p className="mt-3 text-base font-extrabold">{pack.name}</p>
                <p className="mt-1 text-xs text-[#7c8796]">{pack.description}</p>
                <div className="mt-3 flex items-center justify-between gap-2"><span className="text-lg font-black text-[#f56600]">{rupiah(pack.price)}</span><span className={`flex h-5 w-5 items-center justify-center rounded-full border ${selected ? "border-[#ff6b00] bg-[#ff6b00] text-white" : "border-[#d7dde4] text-transparent"}`}><Icon name="check" className="h-3 w-3" /></span></div>
              </button>
            );
          })}
        </div>
      </section>

      <section className="mt-9">
          <div className="mb-4"><h2 className="text-xl font-extrabold sm:text-2xl">Pilih Paket Membership</h2><p className="mt-1 text-sm text-[#7c8796]">Paket dihitung per bulan. Token bonus akan ditambahkan setelah konfirmasi pembayaran.</p></div>
          <div className="grid items-stretch gap-3 lg:grid-cols-3">
            {catalog.membershipPlans.map((plan) => {
              const selected = draft.planId === plan.id;
              return (
                <button key={plan.id} type="button" aria-pressed={selected} onClick={() => selectMembershipPlan(plan.id)} className={`relative flex h-full flex-col rounded-[22px] border p-5 text-left transition hover:-translate-y-0.5 hover:shadow-md sm:p-6 ${selected ? "border-2 border-[#ff6b00] bg-[#fff7f0] shadow-[0_10px_25px_rgba(255,107,0,0.08)]" : "border-[#e2e7ec] bg-white"}`}>
                  {plan.featured && <span className="absolute right-4 top-4 rounded-full bg-[#ff6b00] px-3 py-1 text-[10px] font-extrabold uppercase tracking-wide text-white">Pilihan populer</span>}
                  <div className="flex items-start gap-3 pr-1"><span className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${selected ? "bg-[#ff6b00] text-white" : "bg-[#fff0e5] text-[#f56600]"}`}><Icon name={plan.icon} /></span><div className="min-w-0 flex-1"><h3 className="text-lg font-extrabold">{plan.name}</h3><p className="mt-1 text-xs leading-5 text-[#7c8796]">{plan.description}</p></div><span className={`mt-1 flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${selected ? "border-[#ff6b00] bg-[#ff6b00] text-white" : "border-[#cbd3dc] text-transparent"}`}><Icon name="check" className="h-3 w-3" /></span></div>
                  <div className="mt-5 flex items-baseline gap-1"><span className="text-sm font-bold">Rp</span><span className="text-3xl font-black tracking-tight">{new Intl.NumberFormat("id-ID").format(plan.price)}</span><span className="text-sm text-[#7c8796]">/bln</span></div>
                  <div className="mt-5 flex-1 space-y-2.5">{plan.features.map((feature) => <div key={feature} className="flex items-start gap-2 text-sm text-[#384454]"><span className="mt-0.5 font-black text-[#ff6b00]">✓</span><span>{feature}</span></div>)}</div>
                </button>
              );
            })}
          </div>
      </section>

      {selectionNotice && <p role="alert" className="mt-5 rounded-xl border border-[#fed7aa] bg-[#fff7ed] px-4 py-3 text-sm text-[#9a3412]">{selectionNotice}</p>}

      <section className="mt-8 rounded-2xl border border-[#f1d2bd] bg-white p-4 shadow-sm sm:flex sm:items-center sm:justify-between sm:px-6 sm:py-5">
        <div><p className="text-xs font-bold uppercase tracking-wider text-[#7c8796]">Ringkasan pilihan</p><p className="mt-1 font-extrabold">{summary.itemLabel}</p><p className="mt-1 text-xs text-[#7c8796]">{summary.tokenCount > 0 ? `${summary.tokenCount} token PT akan ditambahkan setelah pembayaran berhasil.` : "Tidak ada token PT tambahan pada pilihan ini."}{tokenOnlySelection ? " Masa membership tidak berubah." : ""}</p></div>
        <div className="mt-4 flex items-center justify-between gap-4 sm:mt-0 sm:justify-end"><div className="sm:text-right"><p className="text-xs text-[#7c8796]">Total pembayaran</p><p className="text-2xl font-black text-[#f56600]">{rupiah(summary.total)}</p></div><button type="button" disabled={!canContinue} onClick={continueToPayment} className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#ff6b00] px-5 py-3 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#ed6100] disabled:cursor-not-allowed disabled:bg-[#cbd5e1]">Lanjut Pembayaran <Icon name="arrow" className="h-4 w-4" /></button></div>
      </section>
      {!canContinue && <p className="mt-2 text-right text-xs text-[#7c8796]">{!membershipActive && !draft.planId ? "Pilih paket membership terlebih dahulu untuk melanjutkan." : "Pilih setidaknya satu paket membership atau Token PT untuk melanjutkan."}</p>}
    </MembershipShell>
  );
}

function OrderSummary({ draft }) {
  const summary = getMembershipPurchaseSummary(draft);
  const displayTotal = summary.total || Number(draft?.supabaseOrderTotal) || 0;
  const displayTitle = summary.plan
    ? `${summary.plan.name}${summary.plan.bonusTokens ? ` + Bonus ${summary.plan.bonusTokens} Token PT` : ""}`
    : summary.tokenPack
      ? `${summary.tokenPack.name} Token PT`
      : draft?.supabaseOrderLabel || "Belum ada pilihan";

  return (
    <section className="rounded-2xl border border-[#e0e5eb] bg-white p-5 sm:p-6">
      <p className="text-sm font-semibold text-[#788391]">Ringkasan Pesanan</p>
      <h2 className="mt-3 text-lg font-extrabold">{displayTitle}</h2>
      {summary.plan && <p className="mt-1 text-sm text-[#697789]">Membership aktif selama satu bulan setelah pembayaran selesai.</p>}
      {summary.tokenPack && summary.plan && <p className="mt-1 text-sm text-[#697789]">Tambahan {summary.tokenPack.tokens} Token PT</p>}
      {summary.tokenPack && !summary.plan && <p className="mt-1 text-sm text-[#697789]">Pembelian token saja. Masa berlaku membership tidak berubah.</p>}
      <div className="mt-5 flex flex-wrap items-end justify-between gap-3 border-t border-[#edf0f3] pt-4"><span className="text-sm text-[#7b8593]">Total Pembayaran</span><Money value={displayTotal} className="text-2xl font-black text-[#f56600] sm:text-3xl" /></div>
      {(summary.plan && summary.tokenPack || summary.promoDiscount > 0) && <div className="mt-3 space-y-1 text-xs text-[#7b8593]">{summary.plan && <div className="flex justify-between gap-3"><span>Harga membership</span><Money value={summary.membershipSubtotal} /></div>}{summary.tokenPack && <div className="flex justify-between gap-3"><span>{summary.tokenPack.name}</span><Money value={summary.tokenSubtotal} /></div>}{summary.promoDiscount > 0 && <div className="flex justify-between gap-3 text-emerald-700"><span>Diskon promo</span><Money value={-summary.promoDiscount} /></div>}</div>}
    </section>
  );
}

export function MembershipPaymentPage() {
  const member = useMemo(() => readDemoMember(), []);
  const navigate = useNavigate();
  const storedDraft = readMembershipCheckoutDraft(member);
  const [draft, setDraft] = useState(storedDraft);
  const [promoCode, setPromoCode] = useState(storedDraft?.promoCode || "");
  const [promoMessage, setPromoMessage] = useState("");
  const [method, setMethod] = useState(storedDraft?.paymentMethod || "QRIS");
  const [isCreatingOrder, setIsCreatingOrder] = useState(false);
  const [orderError, setOrderError] = useState("");
  const [membershipStatus, setMembershipStatus] = useState("loading");

  const tokenOnlyDraft = Boolean(draft && !draft.planId && draft.tokenPackId);

  useEffect(() => {
    if (!tokenOnlyDraft) return undefined;
    let isMounted = true;
    fetchMemberMembershipData()
      .then((data) => {
        if (isMounted) setMembershipStatus(data.membershipStatus);
      })
      .catch(() => {
        if (isMounted) setMembershipStatus("inactive");
      });
    return () => {
      isMounted = false;
    };
  }, [tokenOnlyDraft]);

  if (!draft || (!draft.planId && !draft.tokenPackId) || draft.status === "paid") {
    return <Navigate to="/membership" replace />;
  }
  if (tokenOnlyDraft && membershipStatus === "inactive") {
    return <Navigate to="/membership" replace />;
  }

  const summary = getMembershipPurchaseSummary(draft);
  function updateMethod(nextMethod) {
    setMethod(nextMethod);
    const next = { ...draft, paymentMethod: nextMethod };
    setDraft(next);
    saveMembershipCheckoutDraft(member, next);
  }
  function applyPromo() {
    const normalized = promoCode.trim().toUpperCase();
    if (!draft.planId) {
      setPromoMessage("Kode promo hanya berlaku untuk pembelian paket membership.");
      return;
    }
    if (normalized === "BUGAR10") {
      const selectedPlan = getMembershipPlan(draft.planId);
      const discount = Math.round((selectedPlan?.price || 0) * 0.1);
      const next = { ...draft, promoCode: normalized, promoDiscount: discount, promoApplied: true };
      setDraft(next);
      saveMembershipCheckoutDraft(member, next);
      setPromoMessage("Kode promo berhasil diterapkan.");
    } else {
      const next = { ...draft, promoCode: normalized, promoDiscount: 0, promoApplied: false };
      setDraft(next);
      saveMembershipCheckoutDraft(member, next);
      setPromoMessage(normalized ? "Kode promo tidak valid." : "Masukkan kode promo terlebih dahulu.");
    }
  }
  async function startPayment() {
    if (isCreatingOrder) return;

    setIsCreatingOrder(true);
    setOrderError("");

    try {
      let orderId = draft.supabaseOrderId;

      if (orderId) {
        const existingOrder = await fetchMembershipOrder(orderId).catch(() => null);

        if (isOrderStillPending(existingOrder)) {
          const expectedBackendMethod = method === "QRIS" ? "qris" : "virtual_account";
          if (existingOrder.paymentMethod && existingOrder.paymentMethod !== expectedBackendMethod) {
            throw new Error(
              "Masih ada pesanan aktif dengan metode pembayaran sebelumnya. Batalkan pesanan tersebut terlebih dahulu atau lanjutkan dengan metode yang sama."
            );
          }
        } else {
          // Order lama sudah dibayar/dibatalkan/kedaluwarsa; buat order baru.
          orderId = null;
        }
      }

      if (!orderId) {
        const catalog = await fetchMembershipCatalog();

        const result = await createMembershipOrder({
          draft,
          catalog,
          paymentMethod: method,
        });

        orderId = result.orderId;
      }

      const next = {
        ...draft,
        paymentMethod: method,
        status: "payment_pending",
        supabaseOrderId: orderId,
        receipt: null,
      };

      const saved = saveMembershipCheckoutDraft(member, next);

      if (!saved) {
        throw new Error(
          "Pesanan sudah dibuat, tetapi ID pesanan gagal disimpan di browser. Jangan membuat pesanan baru."
        );
      }

      setDraft(next);

      navigate(
        method === "QRIS"
          ? "/membership/payment/qris"
          : "/membership/payment/va"
      );
    } catch (error) {
      console.error("Create membership order error:", error);
      setOrderError(
        error.message || "Gagal membuat pesanan. Silakan coba kembali."
      );
    } finally {
      setIsCreatingOrder(false);
    }
  }

  return (
    <MembershipShell compact>
      <Breadcrumb current="Pembayaran" onBack={() => navigate("/membership")} />
      <div className="mx-auto max-w-[840px]">
        <h1 className="mb-5 text-3xl font-black tracking-tight sm:text-4xl">Pembayaran</h1>
        <OrderSummary draft={draft} />

        {orderError && (
          <MemberNoticeCard tone="danger" role="alert" className="mt-4" compact>
            {orderError}
          </MemberNoticeCard>
        )}

        <section className="mt-6">
          <h2 className="mb-3 text-lg font-extrabold">Metode Pembayaran</h2>
          <div className="grid gap-3 sm:grid-cols-2">
            {[{ id: "QRIS", icon: "qr", label: "QRIS", description: "Pindai menggunakan aplikasi pembayaran" }, { id: "VA", icon: "bank", label: "Virtual Account & E-Wallet", description: "BCA, Mandiri, BRI, BNI, GoPay, ShopeePay, dll." }].map((item) => (
              <button key={item.id} type="button" disabled={isCreatingOrder} aria-pressed={method === item.id} onClick={() => updateMethod(item.id)} className={`flex items-center gap-3 rounded-xl border bg-white p-4 text-left transition disabled:cursor-not-allowed disabled:opacity-60 ${method === item.id ? "border-2 border-[#ff6b00] bg-[#fff8f2]" : "border-[#e1e6eb] hover:border-[#ffc49e]"}`}>
                <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#fff0e5] text-[#f56600]"><Icon name={item.icon} /></span><span className="min-w-0 flex-1"><span className="block font-extrabold">{item.label}</span><span className="mt-1 block text-xs text-[#7b8593]">{item.description}</span></span><span className={`flex h-5 w-5 items-center justify-center rounded-full border ${method === item.id ? "border-[#ff6b00]" : "border-[#ccd3dc]"}`}>{method === item.id && <span className="h-2.5 w-2.5 rounded-full bg-[#ff6b00]" />}</span>
              </button>
            ))}
          </div>
        </section>
        <section className="mt-6 rounded-2xl border border-[#e1e6eb] bg-white p-4 sm:p-5">
          <label htmlFor="membership-promo" className="text-sm font-bold">Kode Promo</label>
          <div className="mt-2 flex flex-col gap-2 sm:flex-row"><input id="membership-promo" value={promoCode} onChange={(event) => setPromoCode(event.target.value)} placeholder={draft.planId ? "Masukkan Kode Promo" : "Promo hanya untuk paket membership"} disabled={!draft.planId} className="min-h-11 min-w-0 flex-1 rounded-xl border border-[#dfe4ea] px-4 text-sm outline-none transition focus:border-[#ff6b00] focus:ring-4 focus:ring-[#ff6b00]/10 disabled:cursor-not-allowed disabled:bg-[#f4f6f8]" /><button type="button" onClick={applyPromo} disabled={!draft.planId} className="min-h-11 rounded-full border border-[#ff6b00] px-5 text-sm font-extrabold text-[#f56600] transition hover:bg-[#fff0e5] disabled:cursor-not-allowed disabled:opacity-50">Gunakan</button></div>
          {promoMessage && <p role="status" className={`mt-2 text-xs ${promoMessage.includes("berhasil") ? "text-emerald-700" : "text-rose-600"}`}>{promoMessage}</p>}
          <p className="mt-4 flex items-center justify-center gap-2 text-xs text-[#7b8593]"><Icon name="shield" className="h-4 w-4" /> Pembayaran aman &amp; terverifikasi</p>
        </section>
        <div className="mt-6 flex flex-col-reverse gap-3 sm:flex-row sm:items-center sm:justify-between">
          <button type="button" onClick={() => navigate("/membership")} className="min-h-11 rounded-full border border-[#dfe4ea] px-5 text-sm font-bold text-[#5f6b7a] transition hover:bg-white">Kembali pilih paket</button><div className="flex items-center justify-between gap-4 sm:justify-end"><div className="text-right"><p className="text-xs text-[#7b8593]">Total Pembayaran</p><p className="text-xl font-black text-[#f56600]">{rupiah(summary.total)}</p></div>
      <button
        type="button"
        onClick={startPayment}
        disabled={isCreatingOrder}
        className="inline-flex min-h-12 items-center justify-center gap-2 rounded-full bg-[#ff6b00] px-5 py-3 text-sm font-extrabold text-white transition hover:bg-[#ed6100] disabled:cursor-not-allowed disabled:opacity-60"
      >
        {isCreatingOrder ? "Membuat Pesanan..." : "Bayar Sekarang"}
        <Icon name="arrow" className="h-4 w-4" />
      </button>
          </div>
            </div>
      </div>
    </MembershipShell>
  );
}

function isOrderStillPending(order) {
  if (!order) return false;
  if (order.paymentStatus !== "pending" || order.orderStatus !== "pending") {
    return false;
  }
  const expiresAtMs = Date.parse(order.expiresAt || "");
  if (Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now()) {
    return false;
  }
  return true;
}

function requirePendingPayment(member) {
  const draft = readMembershipCheckoutDraft(member);

  if (!draft || !draft.supabaseOrderId || draft.status !== "payment_pending") {
    return null;
  }

  return draft;
}


export function MembershipQrisPage() {
  const member = useMemo(() => readDemoMember(), []);
  const navigate = useNavigate();

  const draft = requirePendingPayment(member);
  const orderId = draft?.supabaseOrderId || null;

  const [chargeData, setChargeData] = useState(null);
  const [isCharging, setIsCharging] = useState(false);
  const [chargeError, setChargeError] = useState("");
  const [isOrderClosed, setIsOrderClosed] = useState(false);
  const [retryCount, setRetryCount] = useState(0);

  useEffect(() => {
    let isMounted = true;

    async function initQrisCharge() {
      if (!orderId) return;

      setIsCharging(true);
      setChargeError("");
      setIsOrderClosed(false);

      try {
        const currentOrder = await fetchMembershipOrder(orderId).catch(() => null);
        if (!isMounted) return;

        if (currentOrder?.paymentStatus === "paid" && currentOrder?.orderStatus === "paid") {
          window.dispatchEvent(new Event(MEMBERSHIP_UPDATED_EVENT));
          navigate(`/membership/success?orderId=${encodeURIComponent(orderId)}`, { replace: true });
          return;
        }

        if (currentOrder && !isOrderStillPending(currentOrder)) {
          setIsOrderClosed(true);
          return;
        }

        const result = await chargeMidtransOrder({
          orderId,
          channel: "qris",
        });

        if (isMounted) {
          setChargeData(result);
        }
      } catch (err) {
        if (isMounted) {
          if (err?.alreadyPaid) {
            navigate(`/membership/success?orderId=${encodeURIComponent(orderId)}`, { replace: true });
            return;
          }
          setChargeError(
            err.message || "Gagal memuat kode QRIS dari Midtrans."
          );
        }
      } finally {
        if (isMounted) {
          setIsCharging(false);
        }
      }
    }

    initQrisCharge();

    return () => {
      isMounted = false;
    };
  }, [orderId, retryCount, navigate]);

  const handleOrderPaid = useCallback((paidOrder) => {
    const paidOrderId = paidOrder?.id;
    const target = paidOrderId
      ? `/membership/success?orderId=${encodeURIComponent(paidOrderId)}`
      : "/membership/success";
    navigate(target, { replace: true });
  }, [navigate]);

  if (!draft) {
    return <Navigate to="/membership" replace />;
  }

  function handleOrderClosed() {
    const nextDraft = {
      ...draft,
      status: "selecting",
      supabaseOrderId: null,
      supabaseOrderTotal: null,
      supabaseOrderLabel: null,
      receipt: null,
    };

    saveMembershipCheckoutDraft(member, nextDraft);
    navigate("/membership");
  }

  return (
    <MembershipShell compact>
      <Breadcrumb current="Pembayaran QRIS" layananTo="/membership" />

      <div className="mx-auto max-w-[800px]">
        <h1 className="mb-5 text-3xl font-black tracking-tight sm:text-4xl">
          Pembayaran QRIS
        </h1>

        <OrderSummary draft={draft} />

        <MembershipOrderStatus
          orderId={draft.supabaseOrderId}
          onOrderClosed={handleOrderClosed}
          onOrderPaid={handleOrderPaid}
        />

        <section className="mt-5 rounded-2xl border border-[#e1e6eb] bg-white p-5 text-center sm:p-7">
          <div className="mx-auto flex max-w-[460px] flex-col items-center">
            {isCharging ? (
              <div className="flex h-[220px] w-[220px] flex-col items-center justify-center rounded-2xl border border-dashed border-[#ffd1af] bg-[#fffaf5] p-4 sm:h-[250px] sm:w-[250px]">
                <span className="h-8 w-8 animate-spin rounded-full border-4 border-[#ffd1af] border-t-[#ff6b00]" />
                <p className="mt-3 text-xs font-bold text-[#9a5b2d]">
                  Membuat QRIS di Midtrans...
                </p>
              </div>
            ) : isOrderClosed ? (
              <MemberNoticeCard
                tone="brand"
                title="Pesanan sudah berakhir atau dibatalkan"
                className="w-full"
                compact
              >
                Silakan tekan tombol &quot;Pilih Paket Kembali&quot; di atas untuk membuat pesanan baru.
              </MemberNoticeCard>
            ) : chargeData?.qrUrl ? (
              <img
                src={chargeData.qrUrl}
                alt="QRIS Pembayaran BugarHub"
                className="h-[220px] w-[220px] rounded-xl border border-[#e5e9ef] bg-white p-2 shadow-sm sm:h-[250px] sm:w-[250px]"
              />
            ) : null}

            {chargeError && (
              <MemberNoticeCard
                tone="danger"
                role="alert"
                title="QRIS Midtrans belum siap"
                className="mt-4 w-full"
                compact
                action={
                  <button
                    type="button"
                    disabled={isCharging}
                    onClick={() => setRetryCount((count) => count + 1)}
                    className="rounded-full bg-[#ff6b00] px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-[#e85c00] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Coba Muat QRIS Lagi
                  </button>
                }
              >
                {chargeError}
              </MemberNoticeCard>
            )}

            {!isOrderClosed && (
              <>
                <p className="mt-5 text-sm leading-6 text-[#364152]">
                  Pindai QRIS menggunakan GoPay, OVO, ShopeePay, DANA,
                  atau Mobile Banking.
                </p>

                <span className="mt-3 rounded-full bg-[#fff0e5] px-4 py-2 text-xs font-bold text-[#f56600]">
                  Menunggu konfirmasi pembayaran
                </span>
              </>
            )}

            {chargeData?.midtransOrderId && (
              <p className="mt-3 text-xs text-[#8a95a3]">
                Ref Midtrans: {chargeData.midtransOrderId}
              </p>
            )}
          </div>
        </section>
      </div>
    </MembershipShell>
  );
}



export function MembershipVirtualAccountPage() {
  const member = useMemo(() => readDemoMember(), []);
  const navigate = useNavigate();

  const draft = requirePendingPayment(member);
  const orderId = draft?.supabaseOrderId || null;

  const [selectedChannelId, setSelectedChannelId] = useState("BCA");
  const [hasSyncedInitialChannel, setHasSyncedInitialChannel] = useState(false);
  const [isOrderClosed, setIsOrderClosed] = useState(false);
  const [chargeData, setChargeData] = useState(null);
  const [isCharging, setIsCharging] = useState(false);
  const [chargeError, setChargeError] = useState("");
  const [copiedField, setCopiedField] = useState("");
  const [instructionsOpen, setInstructionsOpen] = useState(true);
  const [retryCount, setRetryCount] = useState(0);

  const selectedChannel =
    paymentChannelOptions.find((item) => item.id === selectedChannelId) ||
    paymentChannelOptions[0];

  useEffect(() => {
    let isMounted = true;

    async function loadExistingOrderChannel() {
      if (!orderId || hasSyncedInitialChannel) return;

      try {
        const existingOrder = await fetchMembershipOrder(orderId);
        if (!isMounted) return;

        if (existingOrder?.paymentStatus === "paid" && existingOrder?.orderStatus === "paid") {
          window.dispatchEvent(new Event(MEMBERSHIP_UPDATED_EVENT));
          navigate(`/membership/success?orderId=${encodeURIComponent(orderId)}`, { replace: true });
          return;
        }

        if (existingOrder && !isOrderStillPending(existingOrder)) {
          setIsOrderClosed(true);
        }

        if (existingOrder?.paymentChannel) {
          const matchedOption = paymentChannelOptions.find(
            (item) => item.midtransChannel === existingOrder.paymentChannel
          );
          if (matchedOption) {
            setSelectedChannelId(matchedOption.id);
          }
        }
      } catch {
        // Abaikan dan gunakan channel default.
      } finally {
        if (isMounted) {
          setHasSyncedInitialChannel(true);
        }
      }
    }

    loadExistingOrderChannel();

    return () => {
      isMounted = false;
    };
  }, [orderId, hasSyncedInitialChannel, navigate]);

  useEffect(() => {
    let isMounted = true;

    async function initChannelCharge() {
      if (!orderId || !hasSyncedInitialChannel || isOrderClosed) return;

      if (!selectedChannel.coreApiSupported) {
        setChargeData(null);
        setIsCharging(false);
        setChargeError(
          `Channel ${selectedChannel.name} memerlukan aktivasi khusus pada akun merchant Midtrans. Pilih BCA, Mandiri, BRI, BNI, Permata, CIMB, GoPay, ShopeePay, atau gunakan QRIS.`
        );
        return;
      }

      setIsCharging(true);
      setChargeError("");

      try {
        const result = await chargeMidtransOrder({
          orderId,
          channel: selectedChannel.midtransChannel,
          callbackUrl: `${window.location.origin}/membership/success?orderId=${encodeURIComponent(orderId)}`,
        });

        if (isMounted) {
          setChargeData(result);
        }
      } catch (err) {
        if (isMounted) {
          if (err?.alreadyPaid) {
            navigate(`/membership/success?orderId=${encodeURIComponent(orderId)}`, { replace: true });
            return;
          }
          setChargeData(null);
          setChargeError(
            err.message ||
              `Gagal membuat pembayaran ${selectedChannel.name} di Midtrans.`
          );
        }
      } finally {
        if (isMounted) {
          setIsCharging(false);
        }
      }
    }

    initChannelCharge();

    return () => {
      isMounted = false;
    };
  }, [
    orderId,
    hasSyncedInitialChannel,
    isOrderClosed,
    selectedChannel.midtransChannel,
    selectedChannel.coreApiSupported,
    selectedChannel.name,
    retryCount,
    navigate,
  ]);

  const handleOrderPaid = useCallback((paidOrder) => {
    const paidOrderId = paidOrder?.id;
    const target = paidOrderId
      ? `/membership/success?orderId=${encodeURIComponent(paidOrderId)}`
      : "/membership/success";
    navigate(target, { replace: true });
  }, [navigate]);

  if (!draft) {
    return <Navigate to="/membership" replace />;
  }

  const summary = getMembershipPurchaseSummary(draft);
  const displayTotal = summary.total || Number(draft?.supabaseOrderTotal) || 0;
  const isEwallet = selectedChannel.category === "ewallet";
  const isMandiri = selectedChannel.midtransChannel === "mandiri";

  function handleOrderClosed() {
    const nextDraft = {
      ...draft,
      status: "selecting",
      supabaseOrderId: null,
      supabaseOrderTotal: null,
      supabaseOrderLabel: null,
      receipt: null,
    };

    saveMembershipCheckoutDraft(member, nextDraft);
    navigate("/membership");
  }

  async function copyValue(fieldKey, value) {
    if (!value) return;
    try {
      await navigator.clipboard.writeText(String(value));
      setCopiedField(fieldKey);
    } catch {
      setCopiedField("");
    }
  }

  return (
    <MembershipShell compact>
      <Breadcrumb current="Pembayaran VA & E-Wallet" layananTo="/membership" />

      <div className="mx-auto max-w-[800px]">
        <h1 className="mb-5 text-3xl font-black tracking-tight sm:text-4xl">
          Pembayaran Virtual Account &amp; E-Wallet
        </h1>

        <OrderSummary draft={draft} />

        <MembershipOrderStatus
          orderId={draft.supabaseOrderId}
          onOrderClosed={handleOrderClosed}
          onOrderPaid={handleOrderPaid}
        />

        <section className="mt-5">
          <h2 className="mb-3 text-base font-extrabold">
            Pilih Metode Pembayaran
          </h2>

          <PaymentChannelDropdown
            options={paymentChannelOptions}
            selectedId={selectedChannel.id}
            disabled={isCharging}
            onSelect={(channelId) => {
              if (isCharging) return;
              setSelectedChannelId(channelId);
              setCopiedField("");
            }}
          />
        </section>

        <section className="mt-4 rounded-2xl border border-[#e1e6eb] bg-white p-5 sm:p-6">
          {isCharging ? (
            <div className="flex items-center gap-3 py-4 text-sm font-semibold text-[#64748b]">
              <span className="h-5 w-5 animate-spin rounded-full border-2 border-[#ffd1af] border-t-[#ff6b00]" />
              Membuat instruksi {selectedChannel.name} di Midtrans...
            </div>
          ) : chargeError ? (
            <MemberNoticeCard
              tone="danger"
              role="alert"
              title={`Instruksi pembayaran ${selectedChannel.name} belum tersedia`}
              compact
              action={
                selectedChannel.coreApiSupported ? (
                  <button
                    type="button"
                    disabled={isCharging}
                    onClick={() => setRetryCount((count) => count + 1)}
                    className="rounded-full bg-[#ff6b00] px-4 py-1.5 text-xs font-bold text-white transition hover:bg-[#e85c00] disabled:cursor-not-allowed disabled:opacity-60"
                  >
                    Coba Buat Ulang
                  </button>
                ) : null
              }
            >
              {chargeError}
            </MemberNoticeCard>
          ) : isMandiri ? (
            <div className="space-y-4">
              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-[#788391]">
                  Kode Perusahaan (Biller Code)
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-3">
                  <p className="max-w-full break-all text-[clamp(1.125rem,5.5vw,1.5rem)] font-black tracking-wide tabular-nums text-[#172033] sm:tracking-wider">
                    {chargeData?.billerCode || "-"}
                  </p>
                  {chargeData?.billerCode && (
                    <button
                      type="button"
                      onClick={() => copyValue("biller", chargeData.billerCode)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[#fff0e5] px-3.5 py-1.5 text-xs font-extrabold text-[#f56600] transition hover:bg-[#ffe5d1]"
                    >
                      <Icon name="copy" className="h-3.5 w-3.5" />
                      {copiedField === "biller" ? "Tersalin" : "Salin Kode"}
                    </button>
                  )}
                </div>
              </div>

              <div>
                <p className="text-xs font-semibold uppercase tracking-wide text-[#788391]">
                  Kode Bayar / Virtual Account Mandiri (Bill Key)
                </p>
                <div className="mt-1.5 flex flex-wrap items-center gap-3">
                  <p className="max-w-full break-all text-[clamp(1.05rem,5vw,1.875rem)] font-black tracking-wide tabular-nums text-[#172033] sm:tracking-wider">
                    {chargeData?.billKey || "-"}
                  </p>
                  {chargeData?.billKey && (
                    <button
                      type="button"
                      onClick={() => copyValue("billKey", chargeData.billKey)}
                      className="inline-flex min-h-9 items-center gap-1.5 rounded-full bg-[#fff0e5] px-3.5 py-1.5 text-xs font-extrabold text-[#f56600] transition hover:bg-[#ffe5d1]"
                    >
                      <Icon name="copy" className="h-3.5 w-3.5" />
                      {copiedField === "billKey" ? "Tersalin" : "Salin VA"}
                    </button>
                  )}
                </div>
              </div>
            </div>
          ) : isEwallet ? (
            <div>
              <p className="text-sm font-semibold text-[#788391]">
                Pembayaran {selectedChannel.name}
              </p>

              <div className="mt-4 flex flex-col items-start gap-4 sm:flex-row sm:items-center">
                {chargeData?.qrUrl && (
                  <img
                    src={chargeData.qrUrl}
                    alt={`QR ${selectedChannel.name}`}
                    className="h-44 w-44 rounded-xl border border-[#e5e9ef] bg-white p-2 shadow-sm"
                  />
                )}

                <div className="space-y-3">
                  {chargeData?.deeplinkUrl ? (
                    <a
                      href={chargeData.deeplinkUrl}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#ff6b00] px-5 py-2.5 text-sm font-extrabold text-white transition hover:bg-[#e85c00]"
                    >
                      Buka Aplikasi {selectedChannel.name}
                      <Icon name="arrow" className="h-4 w-4" />
                    </a>
                  ) : (
                    <p className="text-sm text-[#4f5c6d]">
                      Gunakan QR di samping pada aplikasi {selectedChannel.name} untuk menyelesaikan pembayaran.
                    </p>
                  )}

                  {chargeData?.midtransOrderId && (
                    <p className="break-all text-xs text-[#8a95a3]">
                      Ref Midtrans: {chargeData.midtransOrderId}
                    </p>
                  )}
                </div>
              </div>
            </div>
          ) : (
            <div>
              <p className="text-sm font-semibold text-[#788391]">
                Nomor Virtual Account {selectedChannel.id}
              </p>

              <p className="mt-3 max-w-full break-all text-[clamp(1.05rem,4.9vw,1.875rem)] font-black tracking-wide tabular-nums text-[#172033] sm:tracking-wider">
                {chargeData?.vaNumber || "-"}
              </p>

              {chargeData?.vaNumber && (
                <button
                  type="button"
                  onClick={() => copyValue("va", chargeData.vaNumber)}
                  className="mt-3 inline-flex min-h-10 items-center gap-2 rounded-full bg-[#fff0e5] px-4 py-2 text-sm font-extrabold text-[#f56600] transition hover:bg-[#ffe5d1]"
                >
                  <Icon name="copy" className="h-4 w-4" />
                  {copiedField === "va" ? "Tersalin" : "Salin VA"}
                </button>
              )}

              {chargeData?.midtransOrderId && (
                <p className="mt-3 break-all text-xs text-[#8a95a3]">
                  Ref Midtrans: {chargeData.midtransOrderId}
                </p>
              )}
            </div>
          )}

          <div className="mt-5 flex items-center justify-between gap-3 border-t border-[#edf0f3] pt-4">
            <span className="text-sm text-[#7b8593]">
              Total Pembayaran
            </span>

            <Money
              value={displayTotal}
              className="text-2xl font-black text-[#f56600]"
            />
          </div>
        </section>

        <section className="mt-4 overflow-hidden rounded-2xl border border-[#e1e6eb] bg-white">
          <button
            type="button"
            aria-expanded={instructionsOpen}
            onClick={() =>
              setInstructionsOpen((open) => !open)
            }
            className="flex min-h-12 w-full items-center justify-between gap-3 px-5 py-4 text-left font-extrabold"
          >
            <span>
              {isEwallet
                ? `Petunjuk Pembayaran ${selectedChannel.name}`
                : "Petunjuk Pembayaran ATM & m-Banking"}
            </span>
            <span
              className={`text-[#7b8593] transition-transform ${
                instructionsOpen ? "rotate-180" : ""
              }`}
            >
              ⌃
            </span>
          </button>

          {instructionsOpen && (
            <ol className="space-y-2 px-5 pb-5 text-sm leading-6 text-[#6d7989]">
              {selectedChannel.instructions.map((step, index) => (
                <li key={step}>
                  {index + 1}. {step}
                </li>
              ))}
            </ol>
          )}
        </section>
      </div>
    </MembershipShell>
  );
}



export function MembershipSuccessPage() {
  const member = useMemo(() => readDemoMember(), []);
  const [searchParams] = useSearchParams();
  const initialDraft = useMemo(
    () => readMembershipCheckoutDraft(member),
    [member]
  );
  const targetOrderId = searchParams.get("orderId") || initialDraft?.supabaseOrderId || null;

  const navigate = useNavigate();

  const [order, setOrder] = useState(null);
  const [memberData, setMemberData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let isMounted = true;

    async function verifyPayment() {
      if (!targetOrderId) {
        setError("ID pesanan tidak ditemukan.");
        setLoading(false);
        return;
      }

      try {
        const result = await fetchMembershipOrder(targetOrderId);

        if (!isMounted) return;

        setOrder(result);

        // Hanya mengambil data Membership jika pembayaran
        // benar-benar sudah terverifikasi.
        if (
          result.paymentStatus === "paid" &&
          result.orderStatus === "paid"
        ) {
          // Bersihkan supabaseOrderId pada draft agar transaksi berikutnya membuat order baru.
          const latestDraft = readMembershipCheckoutDraft(member);
          if (latestDraft && latestDraft.supabaseOrderId === result.id) {
            saveMembershipCheckoutDraft(member, {
              ...latestDraft,
              status: "selecting",
              supabaseOrderId: null,
              supabaseOrderTotal: null,
              supabaseOrderLabel: null,
              receipt: null,
            });
          }

          const updatedMemberData =
            await fetchMemberMembershipData();

          if (isMounted) {
            setMemberData(updatedMemberData);
          }
        }
      } catch (err) {
        if (!isMounted) return;

        setError(
          err.message || "Gagal memverifikasi pembayaran."
        );
      } finally {
        if (isMounted) {
          setLoading(false);
        }
      }
    }

    verifyPayment();

    return () => {
      isMounted = false;
    };
  }, [member, targetOrderId]);

  function returnToMembership() {
    const latestDraft = readMembershipCheckoutDraft(member) || initialDraft;
    if (latestDraft) {
      saveMembershipCheckoutDraft(member, {
        ...latestDraft,
        status: "selecting",
        supabaseOrderId: null,
        supabaseOrderTotal: null,
        supabaseOrderLabel: null,
        receipt: null,
      });
    }
    navigate("/membership");
  }

  if (loading) {
    return (
      <MembershipShell compact>
        <div className="mx-auto max-w-[640px] py-16 text-center text-[#64748b]">
          Memverifikasi pembayaran...
        </div>
      </MembershipShell>
    );
  }

  const paymentVerified =
    order?.paymentStatus === "paid" &&
    order?.orderStatus === "paid";

  if (!paymentVerified) {
    const statusMessage = {
      pending: "Pembayaran belum terverifikasi.",
      cancelled: "Pesanan telah dibatalkan.",
      expired: "Waktu pembayaran telah kedaluwarsa.",
      failed: "Pembayaran gagal diproses.",
      refunded: "Pembayaran telah dikembalikan.",
    };

    return (
      <MembershipShell compact>
        <Breadcrumb current="Status Pembayaran" layananTo="/membership" />

        <div className="mx-auto max-w-[640px] py-8 text-center">
          <div className="rounded-2xl border border-[#fed7aa] bg-[#fff7ed] p-6 sm:p-8">
            <span className="text-3xl">!</span>

            <h1 className="mt-3 text-2xl font-black">
              {order
                ? statusMessage[order.paymentStatus] ||
                  "Pembayaran belum berhasil."
                : "Tidak dapat memverifikasi pesanan."}
            </h1>

            <p className="mt-3 text-sm leading-6 text-[#7b8593]">
              {error ||
                "Membership dan PT Credits belum diaktifkan. Sistem hanya memberikan manfaat setelah pembayaran terverifikasi."}
            </p>

            {order && (
              <p className="mt-4 break-all text-xs text-[#9aa3ae]">
                Order ID: {order.id}
              </p>
            )}
          </div>

          <button
            type="button"
            onClick={
              order?.paymentStatus === "pending"
                ? () =>
                    navigate(
                      order.paymentMethod === "qris"
                        ? "/membership/payment/qris"
                        : "/membership/payment/va"
                    )
                : returnToMembership
            }
            className="mt-6 min-h-12 w-full rounded-full bg-[#ff6b00] px-5 py-3 text-sm font-extrabold text-white transition hover:bg-[#ed6100]"
          >
            {order?.paymentStatus === "pending"
              ? "Kembali ke Halaman Pembayaran"
              : "Pilih Paket Kembali"}
          </button>
        </div>
      </MembershipShell>
    );
  }

  return (
    <MembershipShell compact>
      <Breadcrumb current="Pembayaran Berhasil" layananTo="/membership" />

      <div className="mx-auto max-w-[700px] py-2 text-center sm:py-6">
        <span className="mx-auto flex h-20 w-20 items-center justify-center rounded-full bg-[#e4f8ee] text-[#13a66a]">
          <svg
            viewBox="0 0 24 24"
            className="h-10 w-10"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.5"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path d="m5 12 4.5 4.5L19 7" />
          </svg>
        </span>

        <h1 className="mt-5 text-3xl font-black tracking-tight sm:text-4xl">
          Pembayaran Berhasil!
        </h1>

        <p className="mx-auto mt-3 max-w-lg text-sm leading-6 text-[#6f7b8b] sm:text-base">
          Pembayaran telah diverifikasi oleh sistem BugarHub dan manfaat akunmu sudah aktif.
        </p>

        <section className="mt-7 rounded-2xl border border-[#e1e6eb] bg-white p-5 text-left sm:p-6">
          <dl className="space-y-4 text-sm">
            <div className="flex items-start justify-between gap-4">
              <dt className="text-[#7b8593]">Order ID</dt>
              <dd className="break-all text-right font-extrabold">
                #{order.id}
              </dd>
            </div>

            <div className="flex items-start justify-between gap-4">
              <dt className="text-[#7b8593]">Metode</dt>
              <dd className="font-bold">
                {order.paymentMethod === "virtual_account"
                  ? "Virtual Account"
                  : "QRIS"}
              </dd>
            </div>

            <div className="flex items-start justify-between gap-4">
              <dt className="text-[#7b8593]">Total</dt>
              <dd className="text-right text-xl font-black text-[#f56600]">
                {rupiah(order.total)}
              </dd>
            </div>

            <div className="flex items-start justify-between gap-4">
              <dt className="text-[#7b8593]">Membership</dt>
              <dd className="text-right font-bold">
                {memberData?.activeMembership?.planName ||
                  "Aktif"}
              </dd>
            </div>

            <div className="flex items-start justify-between gap-4">
              <dt className="text-[#7b8593]">Saldo PT Credits</dt>
              <dd className="font-bold text-emerald-700">
                {memberData?.ptCredits ?? 0} sesi
              </dd>
            </div>
          </dl>
        </section>

        <div className="mt-6 flex flex-col gap-3 sm:flex-row">
          <button
            type="button"
            onClick={() => navigate("/book-pt")}
            className="inline-flex min-h-12 flex-1 items-center justify-center gap-2 rounded-full bg-[#ff6b00] px-5 py-3 text-sm font-extrabold text-white transition hover:bg-[#ed6100]"
          >
            Mulai Booking PT
            <Icon name="arrow" className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={() => navigate("/dashboard")}
            className="min-h-12 flex-1 rounded-full border border-[#ff6b00] bg-white px-5 py-3 text-sm font-extrabold text-[#f56600] transition hover:bg-[#fff7f0]"
          >
            Kembali ke Dashboard
          </button>
        </div>
      </div>
    </MembershipShell>
  );
}