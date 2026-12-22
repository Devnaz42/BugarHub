import { useCallback, useEffect, useMemo, useState } from "react";
import AdminSidebar, { AdminIcon } from "../../components/AdminSidebar";
import { createAdminTrainerAccount, fetchAdminTrainers, manageAdminTrainerAccount, updateAdminTrainerProfile } from "../../utils/adminTrainerSupabaseData";

function displayDate(value) {
  if (!value) return "Tanggal belum tersedia";
  return new Date(`${value}T00:00:00`).toLocaleDateString("id-ID", { weekday: "long", day: "numeric", month: "long", year: "numeric" });
}

function ProfileModal({ trainer, onClose, onSave, onDelete }) {
  const [name, setName] = useState(trainer.name);
  const [email, setEmail] = useState(trainer.email);
  const [status, setStatus] = useState(trainer.accountStatus);
  const [phone, setPhone] = useState(trainer.phone);
  const [specialties, setSpecialties] = useState(trainer.specialties.join(", "));
  const [permittedClassTypes, setPermittedClassTypes] = useState((trainer.permittedClassTypes || []).join(", "));
  const [experience, setExperience] = useState(String(trainer.experience));
  const [bio, setBio] = useState(trainer.bio);
  const [busy, setBusy] = useState(false);
  const [showDelete, setShowDelete] = useState(false);
  const [deleteText, setDeleteText] = useState("");
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState("");
  async function submit(event) {
    event.preventDefault(); setBusy(true); setError("");
    try {
      await onSave({
        trainer,
        email,
        status,
        profile: {
          name,
          phone,
          bio,
          experience,
          specialties: specialties.split(",").map((item) => item.trim()).filter(Boolean),
          permittedClassTypes: permittedClassTypes.split(",").map((item) => item.trim()).filter(Boolean),
        },
      });
    } catch (saveError) { setError(saveError.message || "Profil gagal disimpan."); }
    finally { setBusy(false); }
  }
  return <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#172235]/45 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="trainer-profile-title" className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
      <header className="flex items-start justify-between"><div><p className="text-[10px] font-extrabold uppercase tracking-widest text-[#ff6b00]">Profil Trainer</p><h2 id="trainer-profile-title" className="mt-1 text-xl font-extrabold">Edit Profil · {trainer.name}</h2><p className="mt-1 text-sm text-[#7b899e]">Perubahan tersimpan ke profil akun trainer.</p></div><button type="button" onClick={onClose} aria-label="Tutup dialog" className="h-9 w-9 rounded-full border">×</button></header>
      <form onSubmit={submit} className="mt-5 space-y-4">
        <label className="block text-sm font-semibold">Nama lengkap<input value={name} onChange={(e) => setName(e.target.value)} required maxLength={120} className="mt-1.5 h-11 w-full rounded-lg border px-3 font-normal" /></label>
        <div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm font-semibold">Email akun<input type="email" required value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1.5 h-11 w-full rounded-lg border px-3 font-normal" /></label><label className="block text-sm font-semibold">Status akun<select value={status} onChange={(e) => setStatus(e.target.value)} className="mt-1.5 h-11 w-full rounded-lg border bg-white px-3 font-normal"><option value="active">Aktif</option><option value="inactive">Tidak aktif</option><option value="suspended">Ditangguhkan</option></select></label>
          <label className="block text-sm font-semibold">Nomor telepon<input value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1.5 h-11 w-full rounded-lg border px-3 font-normal" /></label><label className="block text-sm font-semibold">Pengalaman (tahun)<input type="number" min="0" max="60" value={experience} onChange={(e) => setExperience(e.target.value)} className="mt-1.5 h-11 w-full rounded-lg border px-3 font-normal" /></label></div>
        <label className="block text-sm font-semibold">Spesialisasi <span className="font-normal text-[#8a97aa]">(pisahkan dengan koma)</span><input value={specialties} onChange={(e) => setSpecialties(e.target.value)} className="mt-1.5 h-11 w-full rounded-lg border px-3 font-normal" /></label>
        <label className="block text-sm font-semibold">Izin kategori kelas <span className="font-normal text-[#8a97aa]">(pisahkan dengan koma, contoh: Yoga, HIIT, Strength)</span><input value={permittedClassTypes} onChange={(e) => setPermittedClassTypes(e.target.value)} placeholder="Yoga, HIIT, Pilates" className="mt-1.5 h-11 w-full rounded-lg border px-3 font-normal" /></label>
        <label className="block text-sm font-semibold">Tentang trainer<textarea rows={4} value={bio} onChange={(e) => setBio(e.target.value)} className="mt-1.5 w-full rounded-lg border px-3 py-2 font-normal" /></label>
        {showDelete && <div className="rounded-xl border border-red-200 bg-red-50 p-3"><p className="text-sm font-bold text-red-800">Hapus akun trainer?</p><p className="mt-1 text-xs leading-5 text-red-700">Aksi ini permanen. Jadwal atau booking yang sudah ada membuat akun tidak dapat dihapus; nonaktifkan akun untuk mempertahankan riwayatnya.</p><label className="mt-2 block text-xs font-semibold text-red-800">Ketik email trainer untuk mengonfirmasi<input value={deleteText} onChange={(e) => setDeleteText(e.target.value)} className="mt-1 h-10 w-full rounded-lg border border-red-200 bg-white px-3 text-sm font-normal" /></label><div className="mt-2 flex justify-end gap-2"><button type="button" onClick={() => { setShowDelete(false); setDeleteText(""); }} className="rounded-lg border border-red-200 bg-white px-3 py-2 text-xs font-bold text-red-800">Batal hapus</button><button type="button" disabled={deleteText.trim().toLowerCase() !== (trainer.email || "").toLowerCase() || deleting} onClick={async () => { setDeleting(true); setError(""); try { await onDelete(trainer); } catch (deleteError) { setError(deleteError.message || "Akun gagal dihapus."); setDeleting(false); } }} className="rounded-lg bg-red-700 px-3 py-2 text-xs font-bold text-white disabled:opacity-50">{deleting ? "Menghapus…" : "Hapus permanen"}</button></div></div>}
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex flex-wrap justify-between gap-2 border-t pt-4"><button type="button" onClick={() => { setShowDelete(true); setError(""); }} className="min-h-10 rounded-lg border border-red-200 px-3 text-sm font-bold text-red-700">Hapus akun</button><div className="flex gap-2"><button type="button" onClick={onClose} className="min-h-10 rounded-lg border px-4 text-sm font-semibold">Batal</button><button disabled={busy || deleting} className="min-h-10 rounded-lg bg-[#ff6b00] px-4 text-sm font-bold text-white disabled:opacity-60">{busy ? "Menyimpan…" : "Simpan Profil"}</button></div></div>
      </form>
    </section>
  </div>;
}

function ScheduleModal({ trainer, onClose }) {
  const [showAllHistory, setShowAllHistory] = useState(false);
  const now = new Date();
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
  const currentTime = `${String(now.getHours()).padStart(2, "0")}:${String(now.getMinutes()).padStart(2, "0")}`;
  const activeEvents = trainer.events
    .filter((event) => event.status !== "completed" && (event.date > today || (event.date === today && event.endTime >= currentTime)))
    .sort((a, b) => `${a.date}T${a.startTime}`.localeCompare(`${b.date}T${b.startTime}`));
  const history = trainer.events
    .filter((event) => event.status === "completed" || event.date < today || (event.date === today && event.endTime < currentTime))
    .sort((a, b) => `${b.date}T${b.startTime}`.localeCompare(`${a.date}T${a.startTime}`));
  const visibleHistory = showAllHistory ? history : history.slice(0, 3);
  const renderEvents = (events) => <ul className="space-y-3">{events.map((event) => <li key={event.id} className="rounded-xl border border-[#e5e9ef] p-4"><div className="flex flex-wrap items-center justify-between gap-2"><strong className="text-[#263346]">{event.title}</strong><span className="rounded-full bg-[#fff1e7] px-2.5 py-1 text-xs font-bold text-[#e85f00]">{event.type}</span></div><p className="mt-2 text-sm text-[#526177]">{displayDate(event.date)} · {event.startTime}–{event.endTime}</p><p className="mt-1 text-xs text-[#7b899e]">{event.location} · Status: {event.status}</p></li>)}</ul>;
  return <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#172235]/45 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="trainer-schedule-title" className="max-h-[85vh] w-full max-w-xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
      <header className="flex items-start justify-between"><div><p className="text-[10px] font-extrabold uppercase tracking-widest text-[#ff6b00]">Jadwal</p><h2 id="trainer-schedule-title" className="mt-1 text-xl font-extrabold">Jadwal · {trainer.name}</h2></div><button type="button" onClick={onClose} aria-label="Tutup dialog" className="h-9 w-9 rounded-full border">×</button></header>
      <section className="mt-5"><h3 className="mb-3 text-sm font-extrabold text-[#263346]">Jadwal aktif <span className="ml-1 text-xs font-semibold text-[#8a97aa]">{activeEvents.length}</span></h3>{activeEvents.length ? renderEvents(activeEvents) : <p className="rounded-lg bg-[#f8fafc] p-4 text-sm text-[#7b899e]">Tidak ada jadwal aktif.</p>}</section>
      <section className="mt-6 border-t border-[#edf0f4] pt-5"><div className="mb-3 flex items-center justify-between gap-3"><h3 className="text-sm font-extrabold text-[#263346]">Riwayat selesai <span className="ml-1 text-xs font-semibold text-[#8a97aa]">{history.length}</span></h3>{history.length > 3 && <button type="button" onClick={() => setShowAllHistory((current) => !current)} className="shrink-0 rounded-md px-2 py-1 text-xs font-bold text-[#e85f00] hover:bg-[#fff1e7]">{showAllHistory ? "Tampilkan lebih sedikit" : "Riwayat lainnya"}</button>}</div>{history.length ? renderEvents(visibleHistory) : <p className="rounded-lg bg-[#f8fafc] p-4 text-sm text-[#7b899e]">Belum ada jadwal yang selesai.</p>}</section>
    </section>
  </div>;
}

function CreateTrainerModal({ onClose, onCreate }) {
  const [fullName, setFullName] = useState("");
  const [email, setEmail] = useState("");
  const [phone, setPhone] = useState("");
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [experienceYears, setExperienceYears] = useState("0");
  const [specializations, setSpecializations] = useState("");
  const [bio, setBio] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  async function submit(event) {
    event.preventDefault(); setError("");
    if (password.length < 8) { setError("Kata sandi sementara minimal 8 karakter."); return; }
    if (password !== confirmPassword) { setError("Konfirmasi kata sandi belum sama."); return; }
    setBusy(true);
    try {
      await onCreate({ fullName, email, phone, password, experienceYears, bio, specializations: specializations.split(",").map((item) => item.trim()).filter(Boolean) });
    } catch (createError) { setError(createError.message || "Akun trainer gagal dibuat."); }
    finally { setBusy(false); }
  }
  return <div className="fixed inset-0 z-[60] flex items-center justify-center bg-[#172235]/50 p-4" onMouseDown={(event) => { if (event.target === event.currentTarget && !busy) onClose(); }}>
    <section role="dialog" aria-modal="true" aria-labelledby="create-trainer-title" className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl bg-white p-5 shadow-2xl sm:p-6">
      <header className="flex items-start justify-between"><div><p className="text-[10px] font-extrabold uppercase tracking-widest text-[#ff6b00]">Akun trainer</p><h2 id="create-trainer-title" className="mt-1 text-xl font-extrabold">Tambah Trainer Baru</h2><p className="mt-1 text-sm text-[#7b899e]">Akun Supabase dan profil trainer akan dibuat bersama.</p></div><button type="button" onClick={onClose} disabled={busy} aria-label="Tutup dialog" className="h-9 w-9 rounded-full border">×</button></header>
      <form onSubmit={submit} className="mt-5 space-y-4">
        <div className="grid gap-4 sm:grid-cols-2"><label className="block text-sm font-semibold">Nama lengkap<input autoFocus required maxLength={120} value={fullName} onChange={(e) => setFullName(e.target.value)} className="mt-1.5 h-11 w-full rounded-lg border px-3 font-normal" /></label><label className="block text-sm font-semibold">Email login<input required type="email" value={email} onChange={(e) => setEmail(e.target.value)} placeholder="trainer@example.com" className="mt-1.5 h-11 w-full rounded-lg border px-3 font-normal" /></label>
          <label className="block text-sm font-semibold">Kata sandi sementara<input required type="password" minLength={8} autoComplete="new-password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1.5 h-11 w-full rounded-lg border px-3 font-normal" /></label><label className="block text-sm font-semibold">Ulangi kata sandi<input required type="password" minLength={8} autoComplete="new-password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} className="mt-1.5 h-11 w-full rounded-lg border px-3 font-normal" /></label>
          <label className="block text-sm font-semibold">Nomor telepon<input value={phone} onChange={(e) => setPhone(e.target.value)} className="mt-1.5 h-11 w-full rounded-lg border px-3 font-normal" /></label><label className="block text-sm font-semibold">Pengalaman (tahun)<input type="number" min="0" max="60" value={experienceYears} onChange={(e) => setExperienceYears(e.target.value)} className="mt-1.5 h-11 w-full rounded-lg border px-3 font-normal" /></label></div>
        <label className="block text-sm font-semibold">Spesialisasi <span className="font-normal text-[#8a97aa]">(pisahkan dengan koma)</span><input value={specializations} onChange={(e) => setSpecializations(e.target.value)} placeholder="Strength Training, Personal Training" className="mt-1.5 h-11 w-full rounded-lg border px-3 font-normal" /></label><label className="block text-sm font-semibold">Tentang trainer<textarea rows={3} value={bio} onChange={(e) => setBio(e.target.value)} className="mt-1.5 w-full rounded-lg border px-3 py-2 font-normal" /></label>
        <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-xs leading-5 text-amber-900">Akun akan langsung aktif dan email dianggap terkonfirmasi. Trainer perlu menerima email dan kata sandi sementara secara langsung, lalu menggantinya setelah masuk.</p>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        <div className="flex justify-end gap-2 border-t pt-4"><button type="button" onClick={onClose} disabled={busy} className="min-h-10 rounded-lg border px-4 text-sm font-semibold">Batal</button><button disabled={busy} className="min-h-10 rounded-lg bg-[#ff6b00] px-4 text-sm font-bold text-white disabled:opacity-60">{busy ? "Membuat akun…" : "Buat Akun Trainer"}</button></div>
      </form>
    </section>
  </div>;
}

function TrainerCreatedModal({ trainer, onClose }) {
  const [copied, setCopied] = useState(false);
  async function copyPassword() {
    try { await navigator.clipboard.writeText(trainer.password); setCopied(true); } catch { setCopied(false); }
  }
  return <div className="fixed inset-0 z-[70] flex items-center justify-center bg-[#172235]/50 p-4"><section role="dialog" aria-modal="true" aria-labelledby="trainer-created-title" className="max-h-[90dvh] w-full max-w-lg overflow-y-auto rounded-2xl bg-white p-6 shadow-2xl">
    <div className="flex h-12 w-12 items-center justify-center rounded-full bg-emerald-50 text-2xl text-emerald-700">✓</div><h2 id="trainer-created-title" className="mt-4 text-xl font-extrabold">Akun trainer berhasil dibuat</h2><p className="mt-1 text-sm text-[#7b899e]">{trainer.fullName} · {trainer.email}</p>
    <label className="mt-5 block text-xs font-bold uppercase tracking-wide text-[#7b899e]">Kata sandi sementara · tampil sekali</label><div className="mt-2 flex items-center gap-2"><code className="min-w-0 flex-1 break-all rounded-lg border bg-[#f8fafc] p-3 text-sm">{trainer.password}</code><button type="button" onClick={copyPassword} className="min-h-10 rounded-lg border px-3 text-sm font-bold">{copied ? "Tersalin" : "Salin"}</button></div>
    <p className="mt-3 text-xs leading-5 text-[#7b899e]">Sampaikan kredensial ini secara langsung kepada trainer. Kata sandi tidak disimpan di tabel profil aplikasi. Minta trainer menggantinya setelah login.</p><button type="button" onClick={onClose} className="mt-5 min-h-11 w-full rounded-lg bg-[#ff6b00] px-4 text-sm font-bold text-white">Selesai</button>
  </section></div>;
}

function TrainerCard({ trainer, onSchedule, onEdit }) {
  return <article className="flex min-w-0 flex-col rounded-xl border border-[#e5e9ef] bg-white p-5 transition hover:shadow-sm">
    <div className="flex items-start justify-between gap-3"><img src={trainer.avatar || "/trainer-avatar-anonymous.svg"} alt={trainer.avatar ? trainer.name : "Foto anonim trainer"} className="h-[68px] w-[68px] rounded-full border object-cover" /><span className={`rounded-md px-2.5 py-1 text-xs font-semibold ${trainer.status === "Aktif" ? "bg-[#e9f8f1] text-emerald-700" : trainer.status === "Ditangguhkan" ? "bg-red-50 text-red-700" : "bg-[#f1f4f8] text-[#718096]"}`}>{trainer.status}</span></div>
    <h2 className="mt-4 text-lg font-extrabold text-[#263346]">{trainer.name}</h2><p className="mt-1 min-h-5 text-sm text-[#7b899e]">{trainer.specialty}</p><p className="mt-2 truncate text-xs text-[#8a97aa]">{trainer.email || "Email belum tersedia"}{trainer.phone ? ` · ${trainer.phone}` : ""}</p>
    <div className="my-4 grid grid-cols-2 gap-4 border-y border-[#e8ecf2] py-3.5"><div><p className="text-lg font-extrabold">{trainer.rating}<span className="ml-0.5 text-[#ff8a00]">★</span></p><p className="mt-0.5 text-xs text-[#7b899e]">Rating member</p></div><div><p className="text-lg font-extrabold">{trainer.sessions}</p><p className="mt-0.5 text-xs text-[#7b899e]">Sesi tersimpan</p></div></div>
    <p className="text-xs text-[#7b899e]">{trainer.experience} tahun pengalaman</p><p className="mt-3 flex min-h-[36px] items-start gap-2 text-xs leading-5 text-[#344155]"><AdminIcon name="calendar" className="mt-0.5 h-4 w-4 shrink-0 text-[#718096]" /><span>{trainer.schedule}</span></p>
    <div className="mt-auto grid grid-cols-2 gap-2 pt-4"><button type="button" onClick={() => onEdit(trainer)} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg border px-3 text-xs font-bold text-[#526177] hover:border-[#ffb987] hover:text-[#e85f00]"><AdminIcon name="user" className="h-4 w-4" /> Edit profil</button><button type="button" onClick={() => onSchedule(trainer)} className="inline-flex min-h-10 items-center justify-center gap-1.5 rounded-lg bg-[#ff6b00] px-3 text-xs font-bold text-white hover:bg-[#ed6200]"><AdminIcon name="calendar" className="h-4 w-4" /> Lihat jadwal</button></div>
  </article>;
}

function AdminTrainersPage() {
  const [trainers, setTrainers] = useState([]);
  const [search, setSearch] = useState("");
  const [statusFilter, setStatusFilter] = useState("Semua status");
  const [modal, setModal] = useState(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const refresh = useCallback(async () => {
    setLoading(true); setError("");
    try { setTrainers(await fetchAdminTrainers()); } catch (loadError) { setError(loadError.message || "Data trainer gagal dimuat."); }
    finally { setLoading(false); }
  }, []);
  useEffect(() => {
    const timer = window.setTimeout(() => { void refresh(); }, 0);
    return () => window.clearTimeout(timer);
  }, [refresh]);
  const filtered = useMemo(() => trainers.filter((trainer) => {
    const term = search.trim().toLowerCase();
    return (!term || `${trainer.name} ${trainer.email} ${trainer.specialty}`.toLowerCase().includes(term)) && (statusFilter === "Semua status" || trainer.status === statusFilter);
  }), [trainers, search, statusFilter]);
  async function saveProfile({ trainer, profile, email, status }) {
    if (!profile.name.trim()) throw new Error("Nama trainer wajib diisi.");
    await updateAdminTrainerProfile(trainer.id, profile);
    await manageAdminTrainerAccount({ action: "update", trainerId: trainer.id, email, status });
    await refresh();
    setModal(null);
    setNotice(`Profil ${profile.name.trim()} berhasil disimpan ke database.`);
  }
  async function createTrainer(payload) {
    const result = await createAdminTrainerAccount(payload);
    await refresh();
    setModal({ type: "created", trainer: { ...result, password: payload.password } });
    setNotice(`Akun trainer ${result.fullName} berhasil dibuat.`);
  }
  async function deleteTrainer(trainer) {
    await manageAdminTrainerAccount({ action: "delete", trainerId: trainer.id });
    await refresh();
    setModal(null);
    setNotice(`Akun trainer ${trainer.name} berhasil dihapus.`);
  }
  const activeCount = trainers.filter((trainer) => trainer.status === "Aktif").length;
  return <main className="min-h-screen bg-[#f8fafc] text-[#263346] md:flex"><AdminSidebar /><div className="min-w-0 flex-1">
    <header className="hidden h-[70px] items-center border-b border-[#e5e9ef] bg-white px-5 sm:px-8 md:flex lg:px-10"><div className="flex items-center gap-3 text-sm"><span className="text-[#8a97aa]">Workspace</span><AdminIcon name="chevron" className="h-4 w-4 text-[#9aa5b4]" /><span className="font-semibold">Kelola Trainer</span></div></header>
    <div className="mx-auto max-w-[1700px] px-5 pb-8 pt-7 sm:px-8 lg:px-10 lg:pt-8"><div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between"><div><h1 className="text-2xl font-extrabold tracking-tight sm:text-[30px]">Kelola Trainer &amp; Instruktur</h1><p className="mt-2 text-sm text-[#7b899e]">Profil, status akun, dan jadwal trainer yang tersimpan di database.</p></div><button type="button" onClick={() => setModal({ type: "create" })} className="inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-lg bg-[#ff6b00] px-5 text-sm font-bold text-white shadow-sm hover:bg-[#ed6200] sm:self-auto"><span className="text-lg leading-none">+</span> Tambah Akun Trainer</button></div>
      <div className="mb-5 flex flex-col gap-3 lg:flex-row lg:items-center lg:justify-between"><label className="flex h-11 w-full max-w-[430px] items-center gap-3 rounded-lg border bg-white px-3.5 text-[#8290a3]"><svg viewBox="0 0 24 24" className="h-5 w-5" fill="none" stroke="currentColor" strokeWidth="1.8"><circle cx="10.8" cy="10.8" r="6.8"/><path d="m16 16 4.5 4.5" /></svg><input aria-label="Cari trainer atau spesialisasi" value={search} onChange={(e) => setSearch(e.target.value)} placeholder="Cari trainer atau spesialisasi..." className="h-full min-w-0 flex-1 bg-transparent text-sm outline-none" /></label><div className="flex flex-wrap items-center gap-2"><span className="rounded-md bg-[#fff1e7] px-2.5 py-1.5 text-xs font-bold text-[#e85f00]">Semua Trainer&nbsp; {trainers.length}</span><span className="rounded-md bg-[#e9f8f1] px-2.5 py-1.5 text-xs font-bold text-emerald-700">Aktif&nbsp; {activeCount}</span><select aria-label="Filter status trainer" value={statusFilter} onChange={(e) => setStatusFilter(e.target.value)} className="h-10 rounded-lg border bg-white px-3 text-sm font-semibold"><option>Semua status</option><option>Aktif</option><option>Tidak aktif</option><option>Ditangguhkan</option></select></div></div>
      {notice && <div role="status" className="mb-4 rounded-lg border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">{notice}</div>}{error && <div role="alert" className="mb-4 flex items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"><span>{error}</span><button type="button" onClick={refresh} className="font-bold underline">Coba lagi</button></div>}
      {loading ? <div className="rounded-xl border bg-white px-5 py-14 text-center text-sm text-[#7b899e]">Memuat data trainer dari database…</div> : <section aria-label="Daftar trainer" className="grid grid-cols-1 gap-5 sm:grid-cols-2 2xl:grid-cols-3">{filtered.map((trainer) => <TrainerCard key={trainer.id} trainer={trainer} onEdit={(selected) => setModal({ type: "profile", trainer: selected })} onSchedule={(selected) => setModal({ type: "schedule", trainer: selected })} />)}{filtered.length === 0 && !error && <div className="rounded-xl border border-dashed bg-white px-5 py-14 text-center text-sm text-[#8a97aa] sm:col-span-2 2xl:col-span-3">{trainers.length ? "Tidak ada trainer yang cocok dengan pencarian atau filter." : "Belum ada akun trainer terdaftar di database."}</div>}</section>}
      <footer className="flex flex-col gap-2 pt-6 text-[11px] text-[#a2adbc] sm:flex-row sm:justify-between"><span>© 2026 BugarHub • Admin workspace</span><span>Data tersinkron dari Supabase</span></footer>
    </div></div>{modal?.type === "profile" && <ProfileModal trainer={modal.trainer} onClose={() => setModal(null)} onSave={saveProfile} onDelete={deleteTrainer} />}{modal?.type === "schedule" && <ScheduleModal trainer={modal.trainer} onClose={() => setModal(null)} />}{modal?.type === "create" && <CreateTrainerModal onClose={() => setModal(null)} onCreate={createTrainer} />}{modal?.type === "created" && <TrainerCreatedModal trainer={modal.trainer} onClose={() => setModal(null)} />}
  </main>;
}

export default AdminTrainersPage;
