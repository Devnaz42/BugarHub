import { useCallback, useEffect, useMemo, useState } from "react";
import AdminSidebar, { AdminIcon } from "../../components/AdminSidebar";
import { fetchAdminMembers, updateAdminMemberStatus } from "../../utils/adminMembersSupabaseData";

const tierColors = ["#ff6b00", "#ffb47c", "#64748b", "#4f9d83", "#8b72c7", "#e27b8a"];

function initials(name) {
  return String(name || "Member")
    .split(/\s+/)
    .slice(0, 2)
    .map((part) => part[0])
    .join("")
    .toUpperCase();
}

function formatDateTime(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (!Number.isFinite(date.getTime())) return "—";
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
    timeZone: "Asia/Makassar",
  }).format(date);
}

function accountStatusLabel(status) {
  if (status === "active") return "Aktif";
  if (status === "suspended") return "Ditangguhkan";
  return "Nonaktif";
}

function StatusBadge({ label, positive = false }) {
  const style = positive
    ? "bg-[#e8f7f0] text-emerald-700"
    : "bg-[#f1f4f8] text-[#718096]";
  return <span className={`inline-flex whitespace-nowrap rounded-md px-2.5 py-1 text-xs font-semibold ${style}`}>{label}</span>;
}

function DistributionCard({ members }) {
  const distribution = useMemo(() => {
    const counts = new Map();
    for (const member of members) {
      const name = member.membershipType || "Belum ada membership";
      counts.set(name, (counts.get(name) || 0) + 1);
    }
    return [...counts.entries()]
      .map(([name, count], index) => ({ name, count, color: tierColors[index % tierColors.length] }))
      .sort((first, second) => second.count - first.count);
  }, [members]);

  const total = members.length;
  let cursor = 0;
  const gradientStops = distribution.map((item) => {
    const start = cursor;
    cursor += total ? (item.count / total) * 100 : 0;
    return `${item.color} ${start}% ${cursor}%`;
  });

  return (
    <article className="rounded-xl border border-[#e5e9ef] bg-white p-5">
      <h2 className="text-base font-bold text-[#2b3749]">Distribusi Tipe Membership</h2>
      <p className="mt-1 text-xs text-[#8a97aa]">Berdasarkan data Member di Supabase</p>
      <div
        className="mx-auto mt-5 flex h-[205px] w-[205px] items-center justify-center rounded-full"
        style={{ background: total ? `conic-gradient(${gradientStops.join(", ")})` : "#eef1f5" }}
        aria-label={`Distribusi membership dari ${total} member`}
      >
        <div className="flex h-[132px] w-[132px] flex-col items-center justify-center rounded-full bg-white">
          <span className="text-[27px] font-extrabold tracking-tight text-[#263346]">{total.toLocaleString("id-ID")}</span>
          <span className="text-xs text-[#8a97aa]">Total member</span>
        </div>
      </div>
      <div className="mt-5 max-h-52 space-y-3 overflow-y-auto">
        {distribution.map((item) => (
          <div key={item.name} className="flex items-center gap-2 text-sm">
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ backgroundColor: item.color }} />
            <span className="min-w-0 flex-1 truncate text-[#526177]">{item.name}</span>
            <span className="font-semibold text-[#344155]">{item.count.toLocaleString("id-ID")}</span>
            <span className="w-12 text-right text-xs text-[#8a97aa]">{total ? `${((item.count / total) * 100).toFixed(1)}%` : "0%"}</span>
          </div>
        ))}
        {!distribution.length && <p className="text-sm text-[#8a97aa]">Belum ada data member.</p>}
      </div>
    </article>
  );
}

function MemberRetentionCard({ activeCount, expiredCount, totalCount, onShowExpired }) {
  const retention = totalCount ? Math.round((activeCount / totalCount) * 1000) / 10 : 0;
  return (
    <article className="rounded-xl border border-[#e5e9ef] bg-white p-5">
      <h2 className="text-base font-bold text-[#2b3749]">Retensi Membership</h2>
      <p className="mt-4 text-[32px] font-extrabold leading-none tracking-tight text-[#263346]">{retention.toFixed(1)}%</p>
      <p className="mt-4 text-sm leading-6 text-[#7b899e]">
        {activeCount.toLocaleString("id-ID")} member memiliki membership aktif dari {totalCount.toLocaleString("id-ID")} akun. {expiredCount.toLocaleString("id-ID")} membership sudah berakhir.
      </p>
      <button type="button" onClick={onShowExpired} className="mt-4 inline-flex items-center gap-2 text-sm font-semibold text-[#e85f00] hover:underline">
        Lihat membership berakhir <AdminIcon name="arrow" className="h-4 w-4" />
      </button>
    </article>
  );
}

function AdminMembersPage() {
  const [members, setMembers] = useState([]);
  const [search, setSearch] = useState("");
  const [tierFilter, setTierFilter] = useState("Semua tipe");
  const [statusFilter, setStatusFilter] = useState("Semua status");
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [updatingMemberId, setUpdatingMemberId] = useState("");
  const [notice, setNotice] = useState("");
  const [error, setError] = useState("");

  const refreshData = useCallback(async ({ silent = false } = {}) => {
    if (silent) setRefreshing(true);
    else setLoading(true);
    try {
      const rows = await fetchAdminMembers();
      setMembers(rows);
      setError("");
    } catch (loadError) {
      setError(loadError.message || "Gagal memuat data Member dari Supabase.");
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void refreshData(); }, 0);
    const handleFocus = () => void refreshData({ silent: true });
    window.addEventListener("focus", handleFocus);
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("focus", handleFocus);
    };
  }, [refreshData]);

  const tiers = useMemo(
    () => [...new Set(members.map((member) => member.membershipType).filter((type) => type && type !== "Belum ada membership"))].sort(),
    [members],
  );
  const activeCount = members.filter((member) => member.membershipStatus === "Aktif").length;
  const expiredCount = members.filter((member) => member.membershipStatus === "Berakhir").length;

  const filteredMembers = useMemo(() => {
    const term = search.trim().toLowerCase();
    return members.filter((member) => {
      const matchesSearch = !term || [member.name, member.email, member.phone]
        .some((value) => String(value || "").toLowerCase().includes(term));
      const matchesTier = tierFilter === "Semua tipe" || member.membershipType === tierFilter;
      const matchesStatus = statusFilter === "Semua status" || member.membershipStatus === statusFilter;
      return matchesSearch && matchesTier && matchesStatus;
    });
  }, [members, search, tierFilter, statusFilter]);

  async function handleAccountStatusChange(member, nextStatus) {
    if (!nextStatus || nextStatus === member.accountStatus) return;
    const confirmed = window.confirm(
      `Ubah status akun ${member.name} menjadi "${accountStatusLabel(nextStatus)}"?`,
    );
    if (!confirmed) return;
    setUpdatingMemberId(member.id);
    setNotice("");
    setError("");
    try {
      await updateAdminMemberStatus(member.id, nextStatus);
      setMembers((current) => current.map((item) => (
        item.id === member.id ? { ...item, accountStatus: nextStatus } : item
      )));
      setNotice(`Status akun ${member.name} berhasil diubah menjadi ${accountStatusLabel(nextStatus)}.`);
    } catch (updateError) {
      setError(updateError.message || "Gagal memperbarui status akun Member.");
    } finally {
      setUpdatingMemberId("");
    }
  }

  return (
    <main className="min-h-screen bg-[#f8fafc] text-[#263346] md:flex">
      <AdminSidebar />
      <div className="min-w-0 flex-1">
        <header className="hidden h-[70px] items-center border-b border-[#e5e9ef] bg-white px-5 sm:px-8 md:flex lg:px-10">
          <div className="flex items-center gap-3 text-sm">
            <span className="text-[#8a97aa]">Workspace</span>
            <AdminIcon name="chevron" className="h-4 w-4 text-[#9aa5b4]" />
            <span className="font-semibold text-[#263346]">Kelola Member</span>
          </div>
        </header>

        <div className="mx-auto max-w-[1700px] px-5 pb-8 pt-7 sm:px-8 lg:px-10 lg:pt-8">
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#263346] sm:text-[30px]">Kelola Member Gym</h1>
              <p className="mt-2 text-sm text-[#7b899e]">Informasi akun dan masa membership seluruh Member dari database.</p>
            </div>
            <button type="button" onClick={() => void refreshData({ silent: true })} disabled={loading || refreshing} className="inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-lg border border-[#dfe5ed] bg-white px-4 text-sm font-semibold text-[#526177] transition hover:border-[#ff6b00] hover:text-[#e85f00] disabled:opacity-50 sm:self-auto">
              {refreshing ? "Memperbarui..." : "Perbarui data"}
            </button>
          </div>

          <div className="mb-5 flex flex-col gap-3 xl:flex-row xl:items-center xl:justify-between">
            <label className="flex h-11 w-full max-w-[420px] items-center gap-3 rounded-lg border border-[#dfe5ed] bg-white px-3.5 text-[#8290a3] focus-within:border-[#ff6b00] focus-within:ring-4 focus-within:ring-[#ff6b00]/10">
              <svg viewBox="0 0 24 24" className="h-5 w-5 shrink-0" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5" strokeLinecap="round" /></svg>
              <input aria-label="Cari nama, email, atau telepon member" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Cari nama, email, atau telepon member..." className="h-full min-w-0 flex-1 bg-transparent text-sm text-[#344155] outline-none placeholder:text-[#a4aebb]" />
              {search && <button type="button" onClick={() => setSearch("")} className="text-xs font-semibold text-[#e85f00]">Hapus</button>}
            </label>
            <div className="flex flex-wrap items-center gap-2">
              <button type="button" onClick={() => setStatusFilter("Semua status")} className={`rounded-md px-2.5 py-1.5 text-xs font-bold ${statusFilter === "Semua status" ? "bg-[#fff1e7] text-[#e85f00]" : "bg-[#fff1e7] text-[#e85f00]"}`}>Semua {members.length.toLocaleString("id-ID")}</button>
              <button type="button" onClick={() => setStatusFilter("Aktif")} className="rounded-md bg-[#e8f7f0] px-2.5 py-1.5 text-xs font-bold text-emerald-700">Aktif {activeCount.toLocaleString("id-ID")}</button>
              <button type="button" onClick={() => setStatusFilter("Berakhir")} className="rounded-md bg-[#f1f4f8] px-2.5 py-1.5 text-xs font-bold text-[#718096]">Berakhir {expiredCount.toLocaleString("id-ID")}</button>
              <div className="relative">
                <select aria-label="Filter tipe membership" value={tierFilter} onChange={(event) => setTierFilter(event.target.value)} className="h-11 min-w-[145px] appearance-none rounded-lg border border-[#dfe5ed] bg-white py-2 pl-3 pr-9 text-sm font-semibold text-[#344155] outline-none focus:border-[#ff6b00]">
                  <option>Semua tipe</option>{tiers.map((tier) => <option key={tier}>{tier}</option>)}
                  {members.some((member) => member.membershipType === "Belum ada membership") && <option>Belum ada membership</option>}
                </select>
                <svg viewBox="0 0 24 24" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748b]" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m7 10 5 5 5-5" /></svg>
              </div>
              <div className="relative">
                <select aria-label="Filter status membership" value={statusFilter} onChange={(event) => setStatusFilter(event.target.value)} className="h-11 min-w-[160px] appearance-none rounded-lg border border-[#dfe5ed] bg-white py-2 pl-3 pr-9 text-sm font-semibold text-[#344155] outline-none focus:border-[#ff6b00]">
                  <option>Semua status</option><option>Aktif</option><option>Berakhir</option><option>Belum Berlangganan</option><option>Akan Datang</option><option>Nonaktif</option>
                </select>
                <svg viewBox="0 0 24 24" className="pointer-events-none absolute right-3 top-1/2 h-4 w-4 -translate-y-1/2 text-[#64748b]" fill="none" stroke="currentColor" strokeWidth="1.8"><path d="m7 10 5 5 5-5" /></svg>
              </div>
            </div>
          </div>

          {notice && <div role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}
          {error && <div role="alert" className="mb-4 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">{error}</div>}

          <div className="grid grid-cols-1 gap-5 2xl:grid-cols-[minmax(0,2.15fr)_minmax(290px,0.8fr)]">
            <section className="min-w-0 overflow-hidden rounded-xl border border-[#e5e9ef] bg-white">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-[#e8ecf2] px-5 py-5">
                <h2 className="text-base font-bold text-[#2b3749]">Daftar Member</h2>
                <span className="text-xs text-[#8a97aa]">{loading ? "Memuat data..." : `${filteredMembers.length.toLocaleString("id-ID")} dari ${members.length.toLocaleString("id-ID")} member`}</span>
              </header>
              <div className="overflow-x-auto">
                <table className="w-full min-w-[1080px] border-collapse text-left">
                  <thead className="bg-[#f3f5f8] text-xs font-semibold text-[#738198]">
                    <tr>
                      <th className="px-4 py-3.5 font-semibold">Nama</th>
                      <th className="px-4 py-3.5 font-semibold">Email</th>
                      <th className="px-4 py-3.5 font-semibold">Telepon</th>
                      <th className="px-4 py-3.5 font-semibold">Tipe Membership</th>
                      <th className="px-4 py-3.5 font-semibold">Status Akun</th>
                      <th className="px-4 py-3.5 font-semibold">Status Membership</th>
                      <th className="px-4 py-3.5 font-semibold">Membership Berakhir (WITA)</th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#e8ecf2]">
                    {loading && <tr><td colSpan="7" className="px-5 py-12 text-center text-sm text-[#8a97aa]">Memuat data Member dan membership dari Supabase...</td></tr>}
                    {!loading && filteredMembers.map((member) => (
                      <tr key={member.id} className="transition hover:bg-[#fffaf6]">
                        <td className="px-4 py-3.5">
                          <div className="flex items-center gap-3 whitespace-nowrap">
                            <span className="flex h-9 w-9 items-center justify-center rounded-full bg-[#f1f4f8] text-[11px] font-bold text-[#8190a4]">{initials(member.name)}</span>
                            <span className="text-sm font-semibold text-[#344155]">{member.name}</span>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-sm text-[#7b899e]">{member.email || "—"}</td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-sm text-[#7b899e]">{member.phone || "—"}</td>
                        <td className="whitespace-nowrap px-4 py-3.5"><span className="inline-flex rounded-md bg-[#f4f6f9] px-2.5 py-1 text-xs font-semibold text-[#64748b]">{member.membershipType}</span></td>
                        <td className="px-4 py-3.5">
                          <select
                            aria-label={`Ubah status akun ${member.name}`}
                            value={member.accountStatus || "inactive"}
                            disabled={updatingMemberId === member.id}
                            onChange={(event) => void handleAccountStatusChange(member, event.target.value)}
                            className={`h-8 rounded-md border px-2 text-xs font-semibold outline-none transition focus:border-[#ff6b00] disabled:opacity-50 ${member.accountStatus === "active" ? "border-emerald-200 bg-[#e8f7f0] text-emerald-700" : member.accountStatus === "suspended" ? "border-red-200 bg-red-50 text-red-700" : "border-[#dfe5ed] bg-[#f1f4f8] text-[#718096]"}`}
                          >
                            <option value="active">Aktif</option>
                            <option value="suspended">Ditangguhkan</option>
                            <option value="inactive">Nonaktif</option>
                          </select>
                        </td>
                        <td className="px-4 py-3.5"><StatusBadge label={member.membershipStatus} positive={member.membershipStatus === "Aktif"} /></td>
                        <td className="whitespace-nowrap px-4 py-3.5 text-sm text-[#526177]">{formatDateTime(member.membershipExpiresAt)}</td>
                      </tr>
                    ))}
                    {!loading && !filteredMembers.length && <tr><td colSpan="7" className="px-5 py-12 text-center text-sm text-[#8a97aa]">{error ? "Data member tidak dapat dimuat." : "Tidak ada member yang cocok dengan pencarian atau filter."}</td></tr>}
                  </tbody>
                </table>
              </div>
              <footer className="flex flex-col gap-3 border-t border-[#e8ecf2] px-5 py-4 text-xs text-[#8a97aa] sm:flex-row sm:items-center sm:justify-between">
                <span>Data profil dan masa membership dibaca langsung dari Supabase.</span>
                <span className="inline-flex items-center gap-2 self-start rounded-md bg-[#f4f6f9] px-3 py-2 font-semibold text-[#718096]">{members.length.toLocaleString("id-ID")} member</span>
              </footer>
            </section>

            <aside className="space-y-5">
              <DistributionCard members={members} />
              <MemberRetentionCard
                activeCount={activeCount}
                expiredCount={expiredCount}
                totalCount={members.length}
                onShowExpired={() => setStatusFilter("Berakhir")}
              />
            </aside>
          </div>

          <footer className="flex flex-col gap-2 pb-2 pt-6 text-[11px] text-[#a2adbc] sm:flex-row sm:items-center sm:justify-between">
            <span>© 2026 BugarHub • Admin workspace</span>
            <span>Data tersinkron dari Supabase</span>
          </footer>
        </div>
      </div>
    </main>
  );
}

export default AdminMembersPage;
