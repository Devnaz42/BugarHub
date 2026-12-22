import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import AdminSidebar, { AdminIcon } from "../../components/AdminSidebar";
import { getStaffSession, setStaffSession } from "../../utils/staffSession";
import {
  fetchCurrentAdminProfile,
  requestCurrentAdminEmailChange,
  sendCurrentAdminPasswordReset,
  saveCurrentAdminProfile,
  saveCurrentAdminSettings,
  uploadCurrentAdminAvatar,
  updateCurrentAdminPassword,
} from "../../utils/adminProfileSupabaseData";

function TextField({ label, name, value, onChange, type = "text", placeholder, autoComplete, disabled = false, required = false }) {
  return <label className="block"><span className="mb-2 block text-sm font-semibold text-[#344155]">{label}</span><input name={name} type={type} value={value} onChange={onChange} placeholder={placeholder} autoComplete={autoComplete} disabled={disabled} required={required} className="h-11 w-full rounded-lg border border-[#dfe5ed] bg-white px-3 text-sm text-[#263346] outline-none transition placeholder:text-[#a2adbc] focus:border-[#ff6b00] focus:ring-4 focus:ring-[#ff6b00]/10 disabled:bg-[#f5f7fa] disabled:text-[#8793a5]" /></label>;
}

const DEFAULT_SETTINGS = { weeklyReport: true, classReminders: true, accountAlerts: true, workoutTips: false };

function AdminProfilePage() {
  const [profile, setProfile] = useState(null);
  const [settings, setSettings] = useState(DEFAULT_SETTINGS);
  const [loading, setLoading] = useState(true);
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingSettings, setSavingSettings] = useState(false);
  const [uploadingAvatar, setUploadingAvatar] = useState(false);
  const [avatarMessage, setAvatarMessage] = useState("");
  const avatarInputRef = useRef(null);
  const [savedMessage, setSavedMessage] = useState("");
  const [profileError, setProfileError] = useState("");
  const [settingsMessage, setSettingsMessage] = useState("");
  const [settingsError, setSettingsError] = useState("");
  const [showPasswordForm, setShowPasswordForm] = useState(false);
  const [passwordForm, setPasswordForm] = useState({ current: "", next: "", confirm: "" });
  const [passwordMessage, setPasswordMessage] = useState("");
  const [passwordError, setPasswordError] = useState("");
  const [savingPassword, setSavingPassword] = useState(false);
  const [sendingReset, setSendingReset] = useState(false);
  const [resetMessage, setResetMessage] = useState("");
  const [resetError, setResetError] = useState("");

  const loadProfile = useCallback(async () => {
    setLoading(true);
    setProfileError("");
    try {
      const result = await fetchCurrentAdminProfile();
      setProfile(result.profile);
      setSettings(result.settings);
    } catch (error) {
      setProfileError(error.message || "Profil admin gagal dimuat.");
    } finally { setLoading(false); }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadProfile(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadProfile]);

  const initials = useMemo(() => (profile?.fullName || "Admin").trim().split(/\s+/).slice(0, 2).map((part) => part[0] || "").join("").toUpperCase() || "AD", [profile?.fullName]);

  async function handleAvatarChange(event) {
    const file = event.target.files?.[0];
    if (!file) return;
    setUploadingAvatar(true);
    setAvatarMessage("");
    setProfileError("");
    try {
      const avatarUrl = await uploadCurrentAdminAvatar(file);
      setProfile((current) => ({ ...current, avatarUrl }));
      setStaffSession("admin", { ...(getStaffSession() || {}), avatar: avatarUrl });
      setAvatarMessage("Foto profil berhasil diperbarui.");
    } catch (error) {
      setProfileError(error.message || "Foto profil gagal diperbarui.");
    } finally {
      setUploadingAvatar(false);
      event.target.value = "";
    }
  }

  function handleProfileChange(event) {
    const { name, value } = event.target;
    setProfile((current) => ({ ...current, [name]: value }));
    setSavedMessage("");
    setProfileError("");
  }

  async function handleSaveProfile(event) {
    event.preventDefault();
    if (!profile?.fullName.trim()) { setProfileError("Nama lengkap wajib diisi."); return; }
    const currentProfile = profile;
    const session = getStaffSession() || {};
    setSavingProfile(true);
    setProfileError("");
    setSavedMessage("");
    try {
      let emailNotice = "";
      if (currentProfile.email.trim().toLowerCase() !== String(session.email || "").toLowerCase()) {
        const emailResult = await requestCurrentAdminEmailChange(currentProfile.email);
        if (emailResult.pendingEmail) {
          emailNotice = ` Permintaan verifikasi email dikirim ke ${emailResult.pendingEmail}; email akun akan berubah setelah dikonfirmasi.`;
        }
      }
      const updated = await saveCurrentAdminProfile(currentProfile);
      const actualEmail = emailNotice ? session.email : (currentProfile.email.trim().toLowerCase() || updated.email);
      const nextProfile = { ...updated, email: actualEmail };
      setProfile(nextProfile);
      setStaffSession("admin", { ...session, id: updated.id, email: actualEmail, username: actualEmail, name: updated.fullName, displayRole: "Super Admin" });
      setSavedMessage(`Informasi profil berhasil disimpan.${emailNotice}`);
    } catch (error) {
      setProfileError(error.message || "Perubahan profil gagal disimpan.");
    } finally { setSavingProfile(false); }
  }

  async function handlePasswordSubmit(event) {
    event.preventDefault();
    setPasswordMessage("");
    setPasswordError("");
    if (passwordForm.next.length < 8) { setPasswordError("Kata sandi baru minimal 8 karakter."); return; }
    if (passwordForm.next !== passwordForm.confirm) { setPasswordError("Konfirmasi kata sandi baru belum sama."); return; }
    setSavingPassword(true);
    try {
      await updateCurrentAdminPassword({ currentPassword: passwordForm.current, newPassword: passwordForm.next });
      setPasswordForm({ current: "", next: "", confirm: "" });
      setPasswordMessage("Kata sandi berhasil diperbarui.");
    } catch (error) {
      setPasswordError(error.message || "Kata sandi gagal diperbarui.");
    } finally { setSavingPassword(false); }
  }

  async function handlePasswordResetEmail() {
    setSendingReset(true);
    setResetMessage("");
    setResetError("");
    try {
      await sendCurrentAdminPasswordReset(profile?.email);
      setResetMessage(`Jika alamat ${profile?.email} dapat menerima email, tautan reset akan dikirim ke sana.`);
    } catch (error) {
      setResetError(error.message || "Tautan reset password gagal dikirim.");
    } finally { setSendingReset(false); }
  }

  async function handleSaveSettings(event) {
    event.preventDefault();
    setSavingSettings(true);
    setSettingsError("");
    setSettingsMessage("");
    try {
      setSettings(await saveCurrentAdminSettings(settings));
      setSettingsMessage("Preferensi notifikasi berhasil disimpan.");
    } catch (error) {
      setSettingsError(error.message || "Preferensi gagal disimpan.");
    } finally { setSavingSettings(false); }
  }

  return <main className="min-h-screen bg-[#f8fafc] text-[#263346] md:flex">
    <AdminSidebar />
    <div className="min-w-0 flex-1">
      <header className="hidden h-[70px] items-center border-b border-[#e5e9ef] bg-white px-5 sm:px-8 md:flex lg:px-10"><div className="flex items-center gap-3 text-sm"><span className="text-[#8a97aa]">Workspace</span><AdminIcon name="chevron" className="h-4 w-4 text-[#9aa5b4]" /><span className="font-semibold text-[#263346]">Profil Admin</span></div></header>
      <div className="mx-auto max-w-[1400px] px-5 pb-8 pt-7 sm:px-8 lg:px-10 lg:pt-8">
        <div className="mb-6"><p className="mb-1 text-xs font-bold uppercase tracking-[0.12em] text-[#ff6b00] sm:hidden">Admin workspace</p><h1 className="text-2xl font-extrabold tracking-tight text-[#263346] sm:text-[30px]">Profil Admin</h1><p className="mt-2 text-sm text-[#7b899e]">Kelola informasi akun, keamanan, dan preferensi admin BugarHub.</p></div>

        {profileError && !profile && <div role="alert" className="mb-5 flex flex-wrap items-center justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"><span>Profil gagal dimuat: {profileError}</span><button type="button" onClick={() => void loadProfile()} className="font-bold underline">Coba lagi</button></div>}

        <section className="mb-5 rounded-2xl border border-[#e5e9ef] bg-white p-5 shadow-[0_2px_7px_rgba(27,39,58,0.015)] sm:p-6">
          {loading ? <div className="h-20 animate-pulse rounded-xl bg-slate-50" /> : profile && <div className="flex flex-col gap-5 sm:flex-row sm:items-center"><div className="flex shrink-0 flex-col items-center gap-2"><div className="flex h-20 w-20 items-center justify-center overflow-hidden rounded-full border-4 border-[#fff0e5] bg-[#ffead9] text-2xl font-extrabold text-[#f56600]">{profile.avatarUrl ? <img src={profile.avatarUrl} alt={`Foto profil ${profile.fullName}`} className="h-full w-full object-cover" /> : initials}</div><button type="button" disabled={uploadingAvatar} onClick={() => avatarInputRef.current?.click()} className="text-xs font-bold text-[#e85f00] hover:underline disabled:opacity-50">{uploadingAvatar ? "Mengunggah…" : "Ubah foto"}</button><input ref={avatarInputRef} type="file" accept="image/jpeg,image/png" onChange={handleAvatarChange} className="sr-only" /></div><div className="min-w-0 flex-1"><div className="flex flex-wrap items-center gap-2"><h2 className="text-xl font-extrabold text-[#263346]">{profile.fullName}</h2><span className={`rounded-full px-2.5 py-1 text-xs font-bold ${profile.status === "active" ? "bg-[#e9f8f1] text-emerald-700" : "bg-red-50 text-red-700"}`}>{profile.status === "active" ? "Akun aktif" : "Akun tidak aktif"}</span></div><p className="mt-1 text-sm text-[#7b899e]">{profile.email}</p><div className="mt-3 flex flex-wrap gap-2"><span className="rounded-md bg-[#f3f5f8] px-2.5 py-1 text-xs font-semibold text-[#66758b]">{profile.role === "admin" ? "Super Admin" : profile.role}</span></div>{avatarMessage && <p role="status" className="mt-2 text-xs text-emerald-700">{avatarMessage}</p>}</div><div className="rounded-xl border border-[#e5e9ef] bg-[#fbfcfe] p-4 sm:min-w-[190px]"><p className="text-xs text-[#8a97aa]">Akses akun</p><p className="mt-1 text-sm font-bold text-[#263346]">Administrator</p><p className="mt-1 text-xs text-[#7b899e]">Terhubung ke Supabase</p></div></div>}
        </section>

        <div className="grid grid-cols-1 gap-5 xl:grid-cols-[minmax(0,1.45fr)_minmax(310px,0.85fr)]">
          <section className="rounded-2xl border border-[#e5e9ef] bg-white p-5 sm:p-6">
            <header className="mb-6 flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#fff1e7] text-[#ff6b00]"><AdminIcon name="user" className="h-5 w-5" /></span><div><h2 className="text-base font-extrabold text-[#2b3749]">Informasi Pribadi</h2><p className="mt-1 text-xs leading-5 text-[#8a97aa]">Data profil disimpan di akun Admin.</p></div></header>
            <form onSubmit={handleSaveProfile} className="space-y-5"><div className="grid grid-cols-1 gap-5 sm:grid-cols-2">
              <TextField label="Nama Lengkap" name="fullName" value={profile?.fullName || ""} onChange={handleProfileChange} placeholder="Masukkan nama lengkap" autoComplete="name" disabled={loading || savingProfile || !profile} required />
              <TextField label="Email" name="email" type="email" value={profile?.email || ""} onChange={handleProfileChange} placeholder="nama@bugarhub.id" autoComplete="email" disabled={loading || savingProfile || !profile} required />
              <TextField label="Nomor Telepon" name="phone" value={profile?.phone || ""} onChange={handleProfileChange} placeholder="Masukkan nomor telepon" autoComplete="tel" disabled={loading || savingProfile || !profile} />
              <label className="block"><span className="mb-2 block text-sm font-semibold text-[#344155]">Role</span><input value={profile?.role === "admin" ? "Super Admin" : profile?.role || ""} readOnly className="h-11 w-full cursor-not-allowed rounded-lg border border-[#e5e9ef] bg-[#f5f7fa] px-3 text-sm text-[#8793a5]" /><span className="mt-1.5 block text-xs text-[#8a97aa]">Role diatur oleh sistem akses.</span></label>
            </div>
              {profileError && profile && <p role="alert" className="rounded-lg border border-red-200 bg-red-50 px-3 py-2.5 text-sm text-red-700">{profileError}</p>}
              {savedMessage && <p role="status" aria-live="polite" className="rounded-lg border border-[#b8ead1] bg-[#effbf5] px-3 py-2.5 text-sm text-[#13744a]">{savedMessage}</p>}
              <div className="flex flex-wrap justify-end gap-3 border-t border-[#edf0f4] pt-5"><button type="button" disabled={loading || savingProfile || !profile} onClick={() => { void loadProfile(); setSavedMessage(""); }} className="inline-flex h-11 items-center justify-center rounded-lg border border-[#dfe5ed] px-4 text-sm font-semibold text-[#536176] transition hover:bg-[#f7f9fb] disabled:opacity-50">Reset</button><button type="submit" disabled={loading || savingProfile || !profile} className="inline-flex h-11 items-center justify-center gap-2 rounded-lg bg-[#ff6b00] px-5 text-sm font-bold text-white transition hover:bg-[#ed6200] disabled:opacity-50"><AdminIcon name="user" className="h-4 w-4" />{savingProfile ? "Menyimpan…" : "Simpan Perubahan"}</button></div>
            </form>
          </section>

          <div className="space-y-5">
            <section className="rounded-2xl border border-[#e5e9ef] bg-white p-5 sm:p-6"><header className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#fff1e7] text-[#ff6b00]"><AdminIcon name="wallet" className="h-5 w-5" /></span><div><h2 className="text-base font-extrabold text-[#2b3749]">Keamanan Akun</h2><p className="mt-1 text-xs leading-5 text-[#8a97aa]">Perbarui kata sandi akun Admin.</p></div></header>
              <div className="mt-5 flex items-center justify-between gap-3 rounded-xl border border-[#edf0f4] p-4"><div><p className="text-sm font-bold text-[#344155]">Password</p></div><button type="button" onClick={() => { setShowPasswordForm((open) => !open); setPasswordMessage(""); setPasswordError(""); }} className="shrink-0 rounded-lg border border-[#dfe5ed] px-3 py-2 text-xs font-bold text-[#344155] transition hover:border-[#ff6b00] hover:text-[#e85f00]">{showPasswordForm ? "Tutup" : "Ubah Password"}</button></div>
              {showPasswordForm && <form onSubmit={handlePasswordSubmit} className="mt-4 space-y-3"><TextField label="Password Saat Ini" name="current" type="password" value={passwordForm.current} onChange={(event) => { setPasswordForm((current) => ({ ...current, current: event.target.value })); setPasswordError(""); setPasswordMessage(""); }} placeholder="Masukkan password saat ini" autoComplete="current-password" required /><TextField label="Password Baru" name="next" type="password" value={passwordForm.next} onChange={(event) => { setPasswordForm((current) => ({ ...current, next: event.target.value })); setPasswordError(""); setPasswordMessage(""); }} placeholder="Minimal 8 karakter" autoComplete="new-password" required /><TextField label="Konfirmasi Password Baru" name="confirm" type="password" value={passwordForm.confirm} onChange={(event) => { setPasswordForm((current) => ({ ...current, confirm: event.target.value })); setPasswordError(""); setPasswordMessage(""); }} placeholder="Ulangi password baru" autoComplete="new-password" required />{passwordError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs leading-5 text-red-700">{passwordError}</p>}{passwordMessage && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-xs leading-5 text-emerald-800">{passwordMessage}</p>}<button type="submit" disabled={savingPassword} className="h-10 w-full rounded-lg bg-[#ff6b00] px-4 text-sm font-bold text-white transition hover:bg-[#ed6200] disabled:opacity-50">{savingPassword ? "Memperbarui…" : "Simpan Password"}</button></form>}
              <div className="mt-4 border-t border-[#edf0f4] pt-4"><button type="button" disabled={sendingReset || !profile?.email} onClick={() => void handlePasswordResetEmail()} className="text-xs font-bold text-[#e85f00] hover:underline disabled:opacity-50">{sendingReset ? "Mengirim tautan…" : "Lupa password? Kirim tautan reset ke email akun"}</button>{resetError && <p role="alert" className="mt-2 rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{resetError}</p>}{resetMessage && <p role="status" className="mt-2 rounded-lg bg-[#fff7f1] px-3 py-2 text-xs leading-5 text-[#9a480e]">{resetMessage}</p>}</div>
            </section>

            <section className="rounded-2xl border border-[#e5e9ef] bg-white p-5 sm:p-6"><header className="flex items-start gap-3"><span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#fff1e7] text-[#ff6b00]"><AdminIcon name="activity" className="h-5 w-5" /></span><div><h2 className="text-base font-extrabold text-[#2b3749]">Preferensi Notifikasi</h2><p className="mt-1 text-xs leading-5 text-[#8a97aa]">Preferensi tersimpan untuk akun ini.</p></div></header>
              <form onSubmit={handleSaveSettings} className="mt-5 space-y-4">{[
                ["weeklyReport", "Laporan operasional mingguan", "Ringkasan aktivitas gym dan pendapatan."],
                ["classReminders", "Pemberitahuan jadwal kelas", "Perubahan jadwal dan kapasitas kelas."],
                ["accountAlerts", "Pembaruan akun Admin", "Aktivitas yang berkaitan dengan akun admin."],
              ].map(([key, label, detail]) => <label key={key} className="flex cursor-pointer items-start justify-between gap-3"><span className="min-w-0"><span className="block text-sm font-semibold text-[#344155]">{label}</span><span className="mt-1 block text-xs leading-5 text-[#8a97aa]">{detail}</span></span><input type="checkbox" checked={settings[key]} disabled={loading || savingSettings} onChange={(event) => { setSettings((current) => ({ ...current, [key]: event.target.checked })); setSettingsMessage(""); setSettingsError(""); }} className="mt-1 h-4 w-4 shrink-0 accent-[#ff6b00]" /></label>)}
                {settingsError && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-xs text-red-700">{settingsError}</p>}{settingsMessage && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-xs text-emerald-800">{settingsMessage}</p>}<button type="submit" disabled={loading || savingSettings} className="h-10 w-full rounded-lg bg-[#ff6b00] px-4 text-sm font-bold text-white transition hover:bg-[#ed6200] disabled:opacity-50">{savingSettings ? "Menyimpan…" : "Simpan Preferensi"}</button>
              </form>
            </section>
          </div>
        </div>

        <footer className="flex flex-col gap-2 pb-2 pt-6 text-[11px] text-[#a2adbc] sm:flex-row sm:items-center sm:justify-between"><span>© {new Date().getFullYear()} BugarHub • Admin workspace</span><span>{loading ? "Memuat profil…" : profile ? "Profil admin terhubung ke Supabase" : "Profil admin tidak tersedia"}</span></footer>
      </div>
    </div>
  </main>;
}

export default AdminProfilePage;
