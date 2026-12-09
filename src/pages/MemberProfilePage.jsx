
import { useEffect, useRef, useState } from "react";
import { Link } from "react-router-dom";
import MemberHeader from "../components/MemberHeader";
import { getMemberInitials } from "../utils/demoData";

import {
  fetchCurrentMemberProfile,
  updateCurrentMemberProfile,
  uploadCurrentMemberAvatar,
  removeCurrentMemberAvatar,
} from "../utils/memberProfileSupabaseData";

function Icon({ name, className = "h-5 w-5" }) {
  const paths = {
    user: (
      <>
        <circle cx="12" cy="8" r="3.2" />
        <path d="M5 20c.5-3.3 2.8-5.2 7-5.2s6.5 1.9 7 5.2" />
      </>
    ),
    camera: (
      <>
        <path d="M4 7h3l1.5-2h7L17 7h3a1 1 0 0 1 1 1v11H3V8a1 1 0 0 1 1-1Z" />
        <circle cx="12" cy="13" r="3.5" />
      </>
    ),
    save: (
      <>
        <path d="M5 3h12l4 4v14H3V3Z" />
        <path d="M7 3v6h10V3M7 21v-8h10v8" />
      </>
    ),
    close: <path d="m6 6 12 12M18 6 6 18" />,
  };

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.8"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {paths[name] || paths.user}
    </svg>
  );
}

function Avatar({ member, size = "h-20 w-20" }) {
  const avatarSrc = member.avatarUrl || member.avatarDataUrl;

  if (avatarSrc) {
    return (
      <img
        src={avatarSrc}
        alt={`Foto profil ${member.name}`}
        className={`${size} rounded-full border-4 border-white object-cover shadow-sm`}
      />
    );
  }

  return (
    <div
      className={`${size} flex items-center justify-center rounded-full border-4 border-white bg-[#fff0e5] text-2xl font-black text-[#f56600] shadow-sm`}
    >
      {getMemberInitials(member.name)}
    </div>
  );
}

function notifyHeader(profile) {
  window.dispatchEvent(
    new CustomEvent("bugarhub-member-profile-updated", {
      detail: profile,
    })
  );

  window.dispatchEvent(
    new CustomEvent("bugarhub-demo-member-updated", {
      detail: profile,
    })
  );
}

export default function MemberProfilePage() {
  const [member, setMember] = useState(null);

  const [form, setForm] = useState({
    name: "",
    email: "",
    phone: "",
    avatarDataUrl: "",
    avatarUrl: "",
  });

  const [status, setStatus] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [isUploadingPhoto, setIsUploadingPhoto] = useState(false);

  const fileInputRef = useRef(null);

  // Ambil profil terbaru dari Supabase ketika halaman dibuka
  useEffect(() => {
    let isMounted = true;

    async function loadProfile() {
      try {
        const profile = await fetchCurrentMemberProfile();

        if (!isMounted) return;

        setMember(profile);

        setForm({
          name: profile.name || "",
          email: profile.email || "",
          phone: profile.phone || "",
          avatarDataUrl: "",
          avatarUrl: profile.avatarUrl || "",
        });

        notifyHeader(profile);
      } catch (error) {
        console.error("Gagal mengambil profil:", error);

        if (isMounted) {
          setStatus({
            type: "error",
            text:
              error.message ||
              "Gagal mengambil data profil dari Supabase.",
          });
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    loadProfile();

    return () => {
      isMounted = false;
    };
  }, []);

  function updateField(field, value) {
    setForm((current) => ({
      ...current,
      [field]: value,
    }));

    setStatus(null);
  }

  // Upload foto langsung ke Supabase Storage
  async function handlePhotoChange(event) {
    const file = event.target.files?.[0];

    event.target.value = "";

    if (!file) return;

    const allowedTypes = [
      "image/jpeg",
      "image/png",
      "image/webp",
    ];

    if (!allowedTypes.includes(file.type)) {
      setStatus({
        type: "error",
        text: "Format foto harus JPG, PNG, atau WEBP.",
      });
      return;
    }

    if (file.size > 1024 * 1024) {
      setStatus({
        type: "error",
        text: "Ukuran foto maksimal 1 MB.",
      });
      return;
    }

    setIsUploadingPhoto(true);
    setStatus(null);

    try {
      const saved = await uploadCurrentMemberAvatar(file);

      setMember(saved);

      setForm((current) => ({
        ...current,
        name: saved.name || "",
        email: saved.email || current.email,
        phone: saved.phone || "",
        avatarUrl: saved.avatarUrl || "",
        avatarDataUrl: "",
      }));

      notifyHeader(saved);

      setStatus({
        type: "success",
        text: "Foto profil berhasil diupload dan disimpan ke Supabase.",
      });
    } catch (error) {
      console.error("Gagal upload foto:", error);

      setStatus({
        type: "error",
        text:
          error.message ||
          "Gagal mengupload foto profil.",
      });
    } finally {
      setIsUploadingPhoto(false);
    }
  }

  // Menghapus foto profil dari Supabase Storage
  async function handleRemovePhoto() {
    if (isUploadingPhoto || !form.avatarUrl) return;

    const confirmed = window.confirm(
      "Apakah kamu yakin ingin menghapus foto profil?"
    );

    if (!confirmed) return;

    setIsUploadingPhoto(true);
    setStatus(null);

    try {
      const saved = await removeCurrentMemberAvatar();

      setMember(saved);

      setForm((current) => ({
        ...current,
        name: saved.name || "",
        email: saved.email || current.email,
        phone: saved.phone || "",
        avatarUrl: "",
        avatarDataUrl: "",
      }));

      notifyHeader(saved);

      setStatus({
        type: "success",
        text: "Foto profil berhasil dihapus.",
      });
    } catch (error) {
      console.error("Gagal menghapus foto:", error);

      setStatus({
        type: "error",
        text:
          error.message ||
          "Gagal menghapus foto profil.",
      });
    } finally {
      setIsUploadingPhoto(false);
    }
  }

  // Menyimpan nama dan nomor telepon
  async function handleSave(event) {
    event.preventDefault();

    if (isSaving || isUploadingPhoto || isLoading) return;

    setIsSaving(true);
    setStatus(null);

    try {
      const saved = await updateCurrentMemberProfile({
        fullName: form.name,
        phone: form.phone,
      });

      setMember(saved);

      setForm((current) => ({
        ...current,
        name: saved.name || "",
        email: saved.email || current.email,
        phone: saved.phone || "",
        avatarUrl: saved.avatarUrl || "",
        avatarDataUrl: "",
      }));

      notifyHeader(saved);

      setStatus({
        type: "success",
        text:
          "Nama dan nomor telepon berhasil disimpan.",
      });
    } catch (error) {
      console.error("Gagal menyimpan profil:", error);

      setStatus({
        type: "error",
        text:
          error.message ||
          "Gagal menyimpan profil. Silakan coba lagi.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  // Reset form ke data yang terakhir diambil dari database
  function handleReset() {
    if (!member) return;

    setForm({
      name: member.name || "",
      email: member.email || "",
      phone: member.phone || "",
      avatarDataUrl: "",
      avatarUrl: member.avatarUrl || "",
    });

    setStatus(null);
  }

  const inputClass =
    "mt-2 h-12 w-full rounded-xl border border-[#e0e3e5] bg-[#fbfbfa] px-4 text-sm text-[#252a2e] outline-none transition placeholder:text-[#9aa0a5] focus:border-[#ff6b00] focus:bg-white focus:ring-4 focus:ring-[#ff6b00]/10";

  const statusClass = {
    success: "border-[#afe8cb] bg-[#effbf5] text-[#147a4c]",
    error: "border-[#ffc8b5] bg-[#fff7f3] text-[#a34200]",
    info: "border-[#c8dffb] bg-[#f2f7ff] text-[#245b91]",
  };

  return (
    <main className="min-h-screen bg-[#f6f7f8] text-[#202326]">
      <MemberHeader />

      <div className="mx-auto max-w-[1120px] px-5 pb-14 pt-7 sm:px-8 sm:pt-10 lg:px-10 lg:pt-12">
        <div className="mb-5 flex items-center gap-2 text-sm font-semibold text-[#737a80]">
          <Link
            to="/dashboard"
            className="transition hover:text-[#f56600]"
          >
            Dashboard
          </Link>
          <span aria-hidden="true">›</span>
          <span className="text-[#f56600]">Edit Profile</span>
        </div>

        <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
          <div>
            <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#f56600]">
              Account
            </p>
            <h1 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">
              Edit Profile
            </h1>
            <p className="mt-2 max-w-2xl text-sm leading-6 text-[#737a80] sm:text-base">
              Kelola nama, email, nomor telepon, dan foto profil member BugarHub.
            </p>
          </div>

          <span className="inline-flex w-fit items-center gap-2 rounded-full border border-[#f1dfd2] bg-white px-3.5 py-2 text-xs font-bold text-[#87593b]">
            <span className="h-2 w-2 rounded-full bg-[#ff6b00]" />
            Member
          </span>
        </div>

        {isLoading && (
          <div className="mt-6 rounded-xl border border-[#e5e7e9] bg-white p-5 text-sm text-[#737a80]">
            Memuat data profil dari Supabase...
          </div>
        )}

        {!isLoading && !member && (
          <div
            role="alert"
            className="mt-6 rounded-xl border border-[#ffc8b5] bg-[#fff7f3] p-5 text-sm text-[#a34200]"
          >
            Profil belum dapat dimuat. Pastikan akun sudah login dan memiliki data pada tabel profiles.
          </div>
        )}

        {member && (
          <>
            <section className="mt-7 rounded-[24px] border border-[#e5e7e9] bg-white p-5 shadow-sm sm:p-7">
              <div className="flex flex-col gap-5 sm:flex-row sm:items-center">
                <Avatar
                  member={{ ...member, ...form }}
                  size="h-20 w-20"
                />

                <div className="min-w-0 flex-1">
                  <h2 className="text-xl font-black">
                    {form.name || "Your name"}
                  </h2>
                  <p className="mt-1 break-all text-sm text-[#727980]">
                    {form.email || "your@email.com"}
                  </p>
                  <span className="mt-2 inline-flex rounded-full bg-[#fff0e5] px-3 py-1 text-xs font-bold text-[#f56600]">
                    Member
                  </span>
                </div>

                <div className="flex flex-wrap gap-2">
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept="image/jpeg,image/png,image/webp"
                    onChange={handlePhotoChange}
                    disabled={isUploadingPhoto || isSaving}
                    className="hidden"
                  />

                  <button
                    type="button"
                    disabled={isUploadingPhoto || isSaving}
                    onClick={() => fileInputRef.current?.click()}
                    className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#e0e3e5] px-3.5 text-sm font-bold text-[#4b5359] transition hover:border-[#ffb98c] hover:bg-[#fff8f3] disabled:cursor-not-allowed disabled:opacity-50"
                  >
                    <Icon name="camera" className="h-4 w-4" />
                    {isUploadingPhoto ? "Uploading..." : "Upload Photo"}
                  </button>

                  {(form.avatarUrl || form.avatarDataUrl) && (
                    <button
                      type="button"
                      disabled={isUploadingPhoto || isSaving}
                      onClick={handleRemovePhoto}
                      className="inline-flex h-10 items-center gap-2 rounded-xl border border-[#e0e3e5] px-3.5 text-sm font-bold text-[#697077] transition hover:bg-[#f6f7f8] disabled:cursor-not-allowed disabled:opacity-50"
                    >
                      <Icon name="close" className="h-4 w-4" />
                      Remove
                    </button>
                  )}
                </div>
              </div>
            </section>

            <form
              onSubmit={handleSave}
              className="mt-5 rounded-[24px] border border-[#e5e7e9] bg-white p-5 shadow-sm sm:p-7"
            >
              <div className="flex items-start gap-3">
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#fff0e5] text-[#f56600]">
                  <Icon name="user" />
                </span>
                <div>
                  <h2 className="text-lg font-black">
                    Personal Information
                  </h2>
                  <p className="mt-1 text-sm text-[#7c8389]">
                    Perubahan nama dan nomor telepon disimpan ke database BugarHub.
                  </p>
                </div>
              </div>

              <div className="mt-6 grid gap-5 sm:grid-cols-2">
                <label className="block text-sm font-semibold text-[#42494e]">
                  Full Name
                  <input
                    value={form.name}
                    onChange={(event) =>
                      updateField("name", event.target.value)
                    }
                    autoComplete="name"
                    required
                    maxLength={80}
                    disabled={isSaving || isUploadingPhoto}
                    className={inputClass}
                    placeholder="Enter your full name"
                  />
                </label>

                <label className="block text-sm font-semibold text-[#42494e]">
                  Email Address
                  <input
                    type="email"
                    value={form.email}
                    readOnly
                    className={`${inputClass} cursor-not-allowed bg-[#f1f2f3]`}
                  />
                  <p className="mt-1.5 text-xs font-normal text-[#858c92]">
                    Email akun dikelola melalui sistem autentikasi.
                  </p>
                </label>

                <label className="block text-sm font-semibold text-[#42494e]">
                  Phone Number{" "}
                  <span className="font-normal text-[#9aa0a5]">
                    (optional)
                  </span>
                  <input
                    value={form.phone}
                    onChange={(event) =>
                      updateField("phone", event.target.value)
                    }
                    autoComplete="tel"
                    maxLength={32}
                    disabled={isSaving || isUploadingPhoto}
                    className={inputClass}
                    placeholder="Enter your phone number"
                  />
                </label>

                <div className="block text-sm font-semibold text-[#42494e]">
                  Account Type
                  <div className="mt-2 flex h-12 items-center justify-between rounded-xl border border-[#e0e3e5] bg-[#f7f8f8] px-4">
                    <span className="text-sm font-medium text-[#626a70]">
                      Member
                    </span>
                    <span className="rounded-full bg-white px-2.5 py-1 text-[11px] font-bold text-[#7b8288]">
                      Active
                    </span>
                  </div>
                  <p className="mt-1.5 text-xs font-normal leading-5 text-[#959ba0]">
                    Jenis akun dikelola melalui sistem BugarHub.
                  </p>
                </div>
              </div>

              {status && (
                <div
                  role="status"
                  className={`mt-5 rounded-xl border px-4 py-3 text-sm leading-5 ${
                    statusClass[status.type] || statusClass.error
                  }`}
                >
                  {status.text}
                </div>
              )}

              <div className="mt-6 flex flex-wrap justify-end gap-3 border-t border-[#eceeef] pt-5">
                <button
                  type="button"
                  onClick={handleReset}
                  disabled={isSaving || isUploadingPhoto}
                  className="inline-flex h-11 items-center justify-center rounded-xl border border-[#dfe2e4] px-5 text-sm font-bold text-[#5a6268] transition hover:bg-[#f7f8f8] disabled:cursor-not-allowed disabled:opacity-50"
                >
                  Reset
                </button>

                <button
                  type="submit"
                  disabled={isSaving || isLoading || isUploadingPhoto}
                  className="inline-flex h-11 items-center justify-center gap-2 rounded-xl bg-[#ff6b00] px-5 text-sm font-extrabold text-white shadow-sm transition hover:bg-[#ec6100] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#ff6b00]/25 disabled:cursor-not-allowed disabled:opacity-60"
                >
                  <Icon name="save" className="h-4 w-4" />
                  {isSaving ? "Saving..." : "Save Changes"}
                </button>
              </div>
            </form>

            <p className="mt-5 rounded-xl border border-[#f3d2bd] bg-[#fff8f3] px-4 py-3 text-xs leading-5 text-[#925b39]">
              Nama, nomor telepon, dan foto profil tersimpan melalui Supabase.
            </p>
          </>
        )}
      </div>
    </main>
  );
}
