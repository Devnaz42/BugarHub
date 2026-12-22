import { useCallback, useEffect, useMemo, useState } from "react";
import { Link } from "react-router-dom";
import AdminSidebar, { AdminIcon } from "../../components/AdminSidebar";
import { fetchAdminDashboardData } from "../../utils/adminDashboardSupabaseData";

const currency = (value) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value || 0);
const compactCurrency = (value) => {
  if (value >= 1_000_000) return `Rp ${(value / 1_000_000).toLocaleString("id-ID", { maximumFractionDigits: 1 })} jt`;
  if (value >= 1_000) return `Rp ${(value / 1_000).toLocaleString("id-ID", { maximumFractionDigits: 0 })} rb`;
  return currency(value);
};

function relativeTime(value) {
  const minutes = Math.max(0, Math.floor((Date.now() - new Date(value).getTime()) / 60000));
  if (minutes < 1) return "Baru saja";
  if (minutes < 60) return `${minutes} menit lalu`;
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return `${hours} jam lalu`;
  return `${Math.floor(hours / 24)} hari lalu`;
}

function RevenueChart({ dailyRevenue }) {
  const points = useMemo(() => {
    if (!dailyRevenue?.length) return "0,224 754,224";
    const max = Math.max(...dailyRevenue.map((item) => item.total), 1);
    return dailyRevenue.map((item, index) => `${Math.round((index / (dailyRevenue.length - 1)) * 754)},${Math.round(214 - (item.total / max) * 190)}`).join(" ");
  }, [dailyRevenue]);
  const labels = [0, 7, 14, 21, 29].map((index) => {
    const date = dailyRevenue?.[index]?.date;
    return date ? date.toLocaleDateString("id-ID", { day: "numeric", month: "short" }) : "—";
  });
  return (
    <div className="relative">
      <div className="absolute inset-y-0 left-0 flex flex-col justify-between pb-5 pt-1 text-[10px] text-[#9aa5b4]">
        <span>{compactCurrency(Math.max(...(dailyRevenue || []).map((item) => item.total), 1))}</span><span>Rp 0</span>
      </div>
      <svg viewBox="0 0 754 238" className="h-[230px] w-full pl-12" role="img" aria-label="Grafik pendapatan membership 30 hari terakhir">
        <defs><linearGradient id="revenueArea" x1="0" y1="0" x2="0" y2="1"><stop offset="0%" stopColor="#ff6b00" stopOpacity="0.16" /><stop offset="100%" stopColor="#ff6b00" stopOpacity="0" /></linearGradient></defs>
        {[8, 62, 116, 170, 224].map((y) => <line key={y} x1="0" y1={y} x2="754" y2={y} stroke="#e7ebf1" strokeWidth="1" />)}
        <polygon points={`0,224 ${points} 754,224`} fill="url(#revenueArea)" />
        <polyline points={points} fill="none" stroke="#ff6b00" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
        <g fill="#8b97a8" fontSize="10">{labels.map((label, index) => <text key={`${label}-${index}`} x={[0, 180, 360, 540, 716][index]} y="237">{label}</text>)}</g>
      </svg>
    </div>
  );
}

function StatCard({ label, value, note, icon }) {
  return (
    <article className="rounded-xl border border-[#e5e9ef] bg-white p-5 shadow-[0_2px_7px_rgba(27,39,58,0.015)]">
      <div className="flex items-start justify-between gap-3"><p className="text-sm font-medium text-[#7b899e]">{label}</p><span className="text-[#7889a2]"><AdminIcon name={icon} className="h-5 w-5" /></span></div>
      <p className="mt-4 text-[30px] font-extrabold leading-none tracking-tight text-[#263346]">{value}</p>
      <p className="mt-4 text-xs text-[#7b899e]">{note}</p>
    </article>
  );
}

function AdminDashboardPage() {
  const [data, setData] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const loadDashboard = useCallback(async () => {
    setLoading(true);
    setError("");
    try { setData(await fetchAdminDashboardData()); }
    catch (loadError) { setError(loadError.message || "Gagal memuat dashboard."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadDashboard(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadDashboard]);

  const stats = data ? [
    { label: "Total Member", value: data.totalMembers.toLocaleString("id-ID"), note: `${data.activeMembers.toLocaleString("id-ID")} membership aktif`, icon: "users" },
    { label: "Pendapatan 30 Hari", value: compactCurrency(data.revenueThisMonth), note: "Dari order berstatus lunas", icon: "wallet" },
    { label: "Trainer Aktif", value: data.activeTrainers.toLocaleString("id-ID"), note: "Akun trainer berstatus aktif", icon: "dumbbell" },
    { label: "Kelas 7 Hari ke Depan", value: data.classesThisWeek.toLocaleString("id-ID"), note: `${data.attendeesThisWeek.toLocaleString("id-ID")} peserta terdaftar`, icon: "calendar" },
  ] : [];

  return (
    <main className="min-h-screen bg-[#f8fafc] text-[#263346] md:flex">
      <AdminSidebar />
      <div className="min-w-0 flex-1">
        <header className="hidden h-[70px] items-center border-b border-[#e5e9ef] bg-white px-5 sm:px-8 md:flex lg:px-10">
          <div className="flex items-center gap-3 text-sm"><span className="text-[#8a97aa]">Workspace</span><AdminIcon name="chevron" className="h-4 w-4 text-[#9aa5b4]" /><span className="font-semibold text-[#263346]">Dashboard</span></div>
        </header>
        <div className="mx-auto max-w-[1600px] px-5 pb-6 pt-7 sm:px-8 lg:px-10 lg:pt-8">
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div><p className="mb-1 text-xs font-bold uppercase tracking-[0.12em] text-[#ff6b00] sm:hidden">Admin workspace</p><h1 className="text-2xl font-extrabold tracking-tight text-[#263346] sm:text-[30px]">Dashboard Utama</h1><p className="mt-2 text-sm text-[#7b899e]">Ringkasan operasional berdasarkan data BugarHub.</p></div>
            <Link to="/admin/members" className="inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-lg bg-[#ff6b00] px-5 text-sm font-bold text-white shadow-sm transition hover:bg-[#ed6200] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#ff6b00]/20 sm:self-auto"><span className="text-lg leading-none">+</span> Kelola Member</Link>
          </div>

          {error && <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"><span>Dashboard gagal dimuat: {error}</span><button type="button" onClick={() => void loadDashboard()} className="font-bold underline">Coba lagi</button></div>}

          <section aria-label="Ringkasan statistik" className="grid grid-cols-1 gap-4 sm:grid-cols-2 2xl:grid-cols-4">
            {loading ? Array.from({ length: 4 }, (_, index) => <div key={index} className="h-[142px] animate-pulse rounded-xl border border-[#e5e9ef] bg-white" />) : stats.map((item) => <StatCard key={item.label} {...item} />)}
          </section>

          <section className="mt-6 grid grid-cols-1 gap-5 2xl:grid-cols-[minmax(0,1.7fr)_minmax(330px,0.9fr)]">
            <article className="min-w-0 rounded-xl border border-[#e5e9ef] bg-white p-5 sm:p-6">
              <header><h2 className="text-base font-bold text-[#2b3749]">Pendapatan 30 Hari</h2><p className="mt-1 text-xs text-[#8a97aa]">Order yang tercatat lunas di database</p></header>
              {loading ? <div className="mt-5 h-[230px] animate-pulse rounded-lg bg-slate-50" /> : data && <><div className="mt-5 flex flex-wrap items-baseline gap-3"><p className="text-[28px] font-extrabold tracking-tight text-[#263346] sm:text-[30px]">{currency(data.revenueThisMonth)}</p><span className="ml-auto text-[10px] text-[#8a97aa]">30 hari terakhir</span></div><div className="mt-1"><RevenueChart dailyRevenue={data.dailyRevenue} /></div><div className="mt-2 flex items-center gap-2 text-xs text-[#7b899e]"><span className="h-2 w-2 rounded-full bg-[#ff6b00]" />Order berstatus lunas</div></>}
            </article>

            <article className="rounded-xl border border-[#e5e9ef] bg-white p-5 sm:p-6">
              <h2 className="text-base font-bold text-[#2b3749]">Aktivitas Terbaru</h2><p className="mt-1 text-xs text-[#8a97aa]">Pendaftaran member dan pembayaran order</p>
              {loading ? <div className="mt-5 h-56 animate-pulse rounded-lg bg-slate-50" /> : data?.activities.length ? <div className="mt-5 space-y-5">{data.activities.map((activity, index) => <div key={`${activity.title}-${activity.at}-${index}`} className="flex gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#fff1e7] text-[#ff6b00]"><AdminIcon name={activity.icon} className="h-[18px] w-[18px]" /></span><div className="min-w-0 flex-1"><p className="text-[13px] font-semibold leading-5 text-[#344155]">{activity.title}</p><p className="mt-0.5 text-xs text-[#7b899e]">{activity.detail}</p><p className="mt-1 text-[11px] text-[#a0aaba]">{relativeTime(activity.at)}</p></div></div>)}</div> : <p className="mt-6 rounded-lg bg-slate-50 p-4 text-sm text-[#7b899e]">Belum ada aktivitas yang tercatat.</p>}
            </article>
          </section>

          <section className="mt-5 grid grid-cols-1 gap-5 xl:grid-cols-2">
            <article className="rounded-xl border border-[#e5e9ef] bg-white p-5 sm:p-6"><h2 className="text-base font-bold text-[#2b3749]">Ringkasan Member</h2><div className="mt-5 grid grid-cols-2 gap-4"><div><p className="text-[26px] font-extrabold leading-none text-[#263346]">{loading ? "—" : data?.activeMembers.toLocaleString("id-ID")}</p><p className="mt-2 text-xs text-emerald-600">Membership aktif</p></div><div><p className="text-[26px] font-extrabold leading-none text-[#263346]">{loading ? "—" : data?.expiredMemberships.toLocaleString("id-ID")}</p><p className="mt-2 text-xs text-[#7b899e]">Membership berakhir</p></div></div><Link to="/admin/members" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#e85f00]">Kelola Member <AdminIcon name="arrow" className="h-4 w-4" /></Link></article>
            <article className="rounded-xl border border-[#e5e9ef] bg-white p-5 sm:p-6"><h2 className="text-base font-bold text-[#2b3749]">Kelas dan Peserta</h2><p className="mt-2 text-sm text-[#7b899e]">Dalam 7 hari ke depan terdapat <strong className="text-[#263346]">{loading ? "—" : data?.classesThisWeek.toLocaleString("id-ID")}</strong> kelas dengan <strong className="text-[#263346]">{loading ? "—" : data?.attendeesThisWeek.toLocaleString("id-ID")}</strong> peserta terdaftar.</p><Link to="/admin/jadwal-kelas" className="mt-5 inline-flex items-center gap-2 text-sm font-semibold text-[#e85f00]">Lihat jadwal kelas <AdminIcon name="arrow" className="h-4 w-4" /></Link></article>
          </section>

          <footer className="flex flex-col gap-2 pb-2 pt-6 text-[11px] text-[#a2adbc] sm:flex-row sm:items-center sm:justify-between"><span>© {new Date().getFullYear()} BugarHub • Admin workspace</span><span>{loading ? "Memuat data..." : data ? `Terakhir diperbarui: ${new Date(data.updatedAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}` : "Data belum tersedia"}</span></footer>
        </div>
      </div>
    </main>
  );
}

export default AdminDashboardPage;
