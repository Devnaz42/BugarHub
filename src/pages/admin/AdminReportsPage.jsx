import { useCallback, useEffect, useState } from "react";
import AdminSidebar, { AdminIcon } from "../../components/AdminSidebar";
import { fetchAdminSalesReport } from "../../utils/adminReportsSupabaseData";

const currency = (value) => new Intl.NumberFormat("id-ID", { style: "currency", currency: "IDR", maximumFractionDigits: 0 }).format(value || 0);
const compactCurrency = (value) => {
  if (value >= 1_000_000) return `Rp ${(value / 1_000_000).toLocaleString("id-ID", { maximumFractionDigits: 1 })} jt`;
  if (value >= 1_000) return `Rp ${(value / 1_000).toLocaleString("id-ID", { maximumFractionDigits: 0 })} rb`;
  return currency(value);
};

function RevenueBars({ months }) {
  const maxTotal = Math.max(...months.map((month) => month.total), 1);
  const plot = { left: 78, top: 20, width: 910, height: 190 };
  const yFor = (value) => plot.top + plot.height - (value / maxTotal) * plot.height;
  const barWidth = Math.min(54, (plot.width / months.length) * 0.38);
  const slotWidth = plot.width / Math.max(months.length, 1);
  const ticks = [0, 0.25, 0.5, 0.75, 1];

  return (
    <svg viewBox="0 0 1010 260" className="mt-5 h-[270px] w-full" role="img" aria-label="Grafik pendapatan enam bulan terakhir">
      {ticks.map((ratio) => {
        const y = yFor(maxTotal * ratio);
        return <g key={ratio}><line x1={plot.left} y1={y} x2={plot.left + plot.width} y2={y} stroke="#e7ebf1" strokeWidth="1" /><text x="0" y={y + 4} fill="#8a97aa" fontSize="12">{compactCurrency(maxTotal * ratio)}</text></g>;
      })}
      {months.map((month, index) => {
        const x = plot.left + slotWidth * index + (slotWidth - barWidth) / 2;
        const membershipHeight = (month.membership / maxTotal) * plot.height;
        const ptHeight = (month.ptTokens / maxTotal) * plot.height;
        const membershipY = plot.top + plot.height - membershipHeight;
        const ptY = membershipY - ptHeight;
        return <g key={month.key}>
          <rect x={x} y={membershipY} width={barWidth} height={membershipHeight} rx="2" fill="#ff6b00" />
          <rect x={x} y={ptY} width={barWidth} height={ptHeight} rx="3" fill="#ffb27d" />
          {month.total > 0 && <text x={x + barWidth / 2} y={Math.max(plot.top + 12, ptY - 8)} textAnchor="middle" fill="#344054" fontSize="11" fontWeight="700">{compactCurrency(month.total)}</text>}
          <text x={x + barWidth / 2} y={plot.top + plot.height + 23} textAnchor="middle" fill={index === months.length - 1 ? "#e85f00" : "#7b899e"} fontSize="12" fontWeight={index === months.length - 1 ? "700" : "400"}>{month.month}</text>
        </g>;
      })}
    </svg>
  );
}

function ReportStatCard({ label, value, note, icon, growth }) {
  const growthText = growth == null ? "Belum ada data bulan lalu untuk perbandingan" : `${growth >= 0 ? "+" : ""}${growth.toLocaleString("id-ID", { maximumFractionDigits: 1 })}% dibanding bulan lalu`;
  return <article className="rounded-xl border border-[#e5e9ef] bg-white p-5 shadow-[0_2px_7px_rgba(27,39,58,0.015)]">
    <div className="flex items-start justify-between gap-3"><p className="text-sm font-medium text-[#7b899e]">{label}</p><span className="text-[#7889a2]"><AdminIcon name={icon} className="h-5 w-5" /></span></div>
    <p className="mt-4 text-[28px] font-extrabold leading-none tracking-tight text-[#263346] sm:text-[30px]">{value}</p>
    {note && <p className="mt-4 text-xs text-[#7b899e]">{note}</p>}
    {growth !== undefined && <p className={`${note ? "mt-1" : "mt-4"} text-xs text-[#7b899e]`}>{growthText}</p>}
  </article>;
}

function AdminReportsPage() {
  const [report, setReport] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const refresh = useCallback(async () => {
    setLoading(true);
    setError("");
    try { setReport(await fetchAdminSalesReport()); }
    catch (loadError) { setError(loadError.message || "Gagal memuat laporan penjualan."); }
    finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);

  const stats = report ? [
    { label: "Pendapatan Membership", value: currency(report.membershipRevenue), note: "Bagian membership dari order lunas", icon: "wallet" },
    { label: "Penjualan Token PT", value: currency(report.ptTokenRevenue), note: `${report.totalTransactions.toLocaleString("id-ID")} transaksi lunas pada periode`, icon: "dumbbell" },
    { label: "Total Pendapatan", value: currency(report.totalRevenue), note: `${report.totalTransactions.toLocaleString("id-ID")} order lunas • ${report.periodLabel}`, icon: "wallet", growth: report.growthPercent },
  ] : [];

  return <main className="min-h-screen bg-[#f8fafc] text-[#263346] md:flex">
    <div className="contents print:hidden"><AdminSidebar /></div>
    <div className="min-w-0 flex-1">
      <header className="hidden h-[70px] items-center border-b border-[#e5e9ef] bg-white px-5 sm:px-8 md:flex lg:px-10 print:hidden"><div className="flex items-center gap-3 text-sm"><span className="text-[#8a97aa]">Workspace</span><AdminIcon name="chevron" className="h-4 w-4 text-[#9aa5b4]" /><span className="font-semibold text-[#263346]">Laporan</span></div></header>
      <div className="mx-auto max-w-[1600px] px-5 pb-6 pt-7 sm:px-8 lg:px-10 lg:pt-8">
        <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
          <div><h1 className="text-2xl font-extrabold tracking-tight text-[#263346] sm:text-[30px]">Laporan Keuangan &amp; Analytics</h1><p className="mt-2 text-sm text-[#7b899e]">Pendapatan dari order yang berstatus lunas di database.</p></div>
          <div className="flex flex-wrap items-center gap-3 print:hidden">
            <span className="inline-flex min-h-11 items-center gap-2 rounded-lg border border-[#e5e9ef] bg-white px-4 text-sm font-semibold text-[#344054]"><AdminIcon name="calendar" className="h-4 w-4" />{loading ? "Memuat periode…" : report?.periodLabel}</span>
            <button type="button" onClick={() => window.print()} disabled={loading || !report} className="inline-flex min-h-11 items-center justify-center gap-2 rounded-lg bg-[#ff6b00] px-5 text-sm font-bold text-white shadow-sm transition hover:bg-[#ed6200] disabled:cursor-not-allowed disabled:opacity-50"><svg viewBox="0 0 24 24" className="h-4 w-4" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4" /><path d="m7 10 5 5 5-5M12 15V3" /></svg>Export PDF</button>
          </div>
        </div>

        {error && <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"><span>Laporan gagal dimuat: {error}</span><button type="button" onClick={() => void refresh()} className="font-bold underline">Coba lagi</button></div>}

        <section aria-label="Ringkasan pendapatan" className="grid grid-cols-1 gap-4 md:grid-cols-3">
          {loading ? Array.from({ length: 3 }, (_, index) => <div key={index} className="h-[142px] animate-pulse rounded-xl border border-[#e5e9ef] bg-white" />) : stats.map((item) => <ReportStatCard key={item.label} {...item} />)}
        </section>

        <section className="mt-6 rounded-xl border border-[#e5e9ef] bg-white p-5 sm:p-6">
          <div className="flex flex-wrap items-start justify-between gap-3"><div><h2 className="text-base font-bold text-[#2b3749]">Pendapatan Per Bulan</h2><p className="mt-1 text-xs text-[#8a97aa]">Enam bulan terakhir • nilai order lunas dialokasikan ke item order</p></div></div>
          <div className="mt-4 flex flex-wrap items-center gap-5 text-xs text-[#7b899e]"><span className="inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#ff6b00]" />Membership</span><span className="inline-flex items-center gap-2"><span className="h-2 w-2 rounded-full bg-[#ffb27d]" />Token PT</span><span className="text-[#a0aaba]">Dalam rupiah</span></div>
          {loading ? <div className="mt-5 h-[270px] animate-pulse rounded-lg bg-slate-50" /> : report && <RevenueBars months={report.months} />}
        </section>

        <section className="mt-6 overflow-hidden rounded-xl border border-[#e5e9ef] bg-white">
          <header className="flex flex-wrap items-center justify-between gap-3 border-b border-[#e5e9ef] px-5 py-4 sm:px-6"><h2 className="text-base font-bold text-[#2b3749]">Rincian Penjualan</h2><span className="rounded-md bg-[#f4f6f9] px-3 py-1.5 text-xs font-semibold text-[#7b899e]">{report?.periodLabel || "—"}</span></header>
          <div className="overflow-x-auto"><table className="w-full min-w-[760px] border-collapse text-left text-sm">
            <thead className="bg-[#f4f6f8] text-xs font-semibold text-[#7b899e]"><tr><th className="px-5 py-3.5 sm:px-6">Produk / Layanan</th><th className="px-4 py-3.5">Transaksi</th><th className="px-4 py-3.5">Harga rata-rata</th><th className="px-4 py-3.5">Pendapatan</th><th className="px-5 py-3.5 sm:px-6">Kontribusi</th></tr></thead>
            <tbody>
              {loading ? <tr><td colSpan="5" className="px-5 py-10 text-center text-sm text-[#7b899e]">Memuat rincian penjualan…</td></tr> : report?.salesRows.length ? report.salesRows.map((row) => <tr key={row.item} className="border-t border-[#e8ebf0]"><td className="px-5 py-4 font-semibold text-[#344054] sm:px-6"><span>{row.item}</span><span className="ml-2 rounded bg-[#f4f6f9] px-2 py-1 text-[10px] font-semibold text-[#7b899e]">{row.type === "membership" ? "Membership" : row.type === "ptTokens" ? "Token PT" : "Lainnya"}</span></td><td className="px-4 py-4 text-[#7b899e]">{row.transactions.toLocaleString("id-ID")}</td><td className="px-4 py-4 text-[#7b899e]">{currency(row.averagePrice)}</td><td className="px-4 py-4 font-semibold text-[#344054]">{currency(row.revenue)}</td><td className="px-5 py-4 text-[#7b899e] sm:px-6">{row.contribution.toLocaleString("id-ID", { maximumFractionDigits: 1 })}%</td></tr>) : <tr><td colSpan="5" className="px-5 py-10 text-center text-sm text-[#7b899e]">Belum ada order lunas pada periode ini.</td></tr>}
              {!loading && report && <tr className="border-t border-[#f4d2bc] bg-[#fff1e7]"><td className="px-5 py-4 font-extrabold text-[#263346] sm:px-6">Total Pendapatan</td><td className="px-4 py-4 font-bold text-[#263346]">{report.totalTransactions.toLocaleString("id-ID")}</td><td className="px-4 py-4 text-[#7b899e]">—</td><td className="px-4 py-4 font-extrabold text-[#c94e00]">{currency(report.totalRevenue)}</td><td className="px-5 py-4 font-extrabold text-[#263346] sm:px-6">{report.totalRevenue ? "100%" : "0%"}</td></tr>}
            </tbody>
          </table></div>
        </section>

        <footer className="mt-6 flex flex-wrap items-center justify-between gap-2 text-[11px] text-[#9aa5b4]"><span>© {new Date().getFullYear()} BugarHub • Admin workspace</span><span>{loading ? "Memuat data…" : report ? `Terakhir diperbarui: ${new Date(report.updatedAt).toLocaleString("id-ID", { dateStyle: "medium", timeStyle: "short" })}` : "Data belum tersedia"}</span></footer>
        <div className="mt-3 rounded-lg border border-[#ffd0ac] bg-[#fff9f4] px-4 py-3 text-xs leading-5 text-[#a84c10] print:hidden">Pendapatan dihitung hanya dari order berstatus lunas dan dikelompokkan berdasarkan waktu order dibuat. Personal Training ditampilkan sebagai penjualan token PT; booking sesi tidak dihitung sebagai transaksi terpisah.</div>
      </div>
    </div>
  </main>;
}

export default AdminReportsPage;
