import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import Logo from "../../components/Logo";
import { supabase } from "../../lib/supabaseClient";

export default function AdminResetPasswordPage() {
  const [ready, setReady] = useState(false);
  const [password, setPassword] = useState("");
  const [confirmPassword, setConfirmPassword] = useState("");
  const [saving, setSaving] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const isRecoveryUrl = new URLSearchParams(window.location.search).has("code")
      || new URLSearchParams(window.location.hash.replace(/^#/, "")).get("type") === "recovery";
    if (isRecoveryUrl) setReady(true);
    const { data } = supabase.auth.onAuthStateChange((event) => {
      if (event === "PASSWORD_RECOVERY") setReady(true);
    });
    return () => data.subscription.unsubscribe();
  }, []);

  async function submit(event) {
    event.preventDefault();
    setError("");
    setMessage("");
    if (!ready) { setError("Buka halaman ini melalui tautan reset password yang dikirim ke email Admin."); return; }
    if (password.length < 8) { setError("Password baru minimal 8 karakter."); return; }
    if (password !== confirmPassword) { setError("Konfirmasi password belum cocok."); return; }
    setSaving(true);
    const { error: updateError } = await supabase.auth.updateUser({ password });
    setSaving(false);
    if (updateError) { setError(`Password gagal diperbarui: ${updateError.message}`); return; }
    setPassword("");
    setConfirmPassword("");
    setMessage("Password berhasil diperbarui. Silakan masuk menggunakan password baru.");
  }

  return <main className="flex min-h-screen items-center justify-center bg-[#f8fafc] px-4 py-10 text-[#263346]">
    <section className="w-full max-w-md rounded-2xl border border-[#e5e9ef] bg-white p-6 shadow-sm sm:p-8">
      <div className="mb-7 flex justify-center"><Logo /></div>
      <h1 className="text-center text-2xl font-extrabold">Reset Password Admin</h1>
      <p className="mt-2 text-center text-sm leading-6 text-[#7b899e]">Tentukan password baru untuk akun Admin BugarHub.</p>
      <form onSubmit={submit} className="mt-6 space-y-4">
        <label className="block text-sm font-semibold">Password baru<input required minLength={8} type="password" autoComplete="new-password" value={password} onChange={(event) => setPassword(event.target.value)} className="mt-2 h-11 w-full rounded-lg border border-[#dfe5ed] px-3 font-normal outline-none focus:border-[#ff6b00] focus:ring-4 focus:ring-[#ff6b00]/10" /></label>
        <label className="block text-sm font-semibold">Konfirmasi password<input required minLength={8} type="password" autoComplete="new-password" value={confirmPassword} onChange={(event) => setConfirmPassword(event.target.value)} className="mt-2 h-11 w-full rounded-lg border border-[#dfe5ed] px-3 font-normal outline-none focus:border-[#ff6b00] focus:ring-4 focus:ring-[#ff6b00]/10" /></label>
        {error && <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">{error}</p>}
        {message && <p role="status" className="rounded-lg bg-emerald-50 px-3 py-2 text-sm text-emerald-800">{message}</p>}
        <button type="submit" disabled={saving} className="min-h-11 w-full rounded-lg bg-[#ff6b00] px-4 text-sm font-bold text-white hover:bg-[#ed6200] disabled:opacity-50">{saving ? "Menyimpan…" : "Simpan Password Baru"}</button>
      </form>
      <p className="mt-5 text-center text-sm text-[#7b899e]">Kembali ke <Link to="/admin/login" className="font-bold text-[#e85f00] hover:underline">login Admin</Link></p>
    </section>
  </main>;
}
