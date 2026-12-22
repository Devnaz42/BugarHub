import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import MemberHeader from "../../components/MemberHeader";
import { MemberNoticeCard } from "../../components/MemberUi";
import { fetchCurrentMemberProfile } from "../../utils/memberProfileSupabaseData";
import {
  DEFAULT_MEMBER_SETTINGS,
  fetchCurrentMemberSettings,
  saveCurrentMemberSettings,
} from "../../utils/memberSettingsSupabaseData";
import { dispatchMemberSettingsUpdated } from "../../utils/memberNotificationData";

function Icon({ name, className = "h-5 w-5" }) {
  const paths = {
    bell: <><path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" /><path d="M10 21h4" /></>,
    calendar: <><rect x="3.5" y="5" width="17" height="15.5" rx="2.2" /><path d="M7.5 3v4M16.5 3v4M3.5 9.5h17" /></>,
    activity: <path d="M3 12h4l3-8 4 16 3-8h4" />,
    shield: <><path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" /><path d="m9 12 2 2 4-4" /></>,
    save: <><path d="M5 3h12l4 4v14H3V3Z" /><path d="M7 3v6h10V3M7 21v-8h10v8" /></>,
  };
  return <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" className={className} aria-hidden="true">{paths[name] || paths.bell}</svg>;
}

const preferenceItems = [
  { key: "weeklyReport", title: "Laporan mingguan", description: "Ringkasan aktivitas latihan dan jadwal setiap minggu.", icon: "activity" },
  { key: "classReminders", title: "Pengingat jadwal kelas", description: "Pengingat untuk kelas yang sudah kamu pesan.", icon: "calendar" },
  { key: "workoutTips", title: "Tips dan panduan latihan", description: "Informasi program latihan dan kebiasaan sehat.", icon: "bell" },
  { key: "accountAlerts", title: "Pemberitahuan akun", description: "Informasi penting mengenai akun dan membership.", icon: "shield" },
];

export default function MemberSettingsPage() {
  const [member, setMember] = useState(null);
  const [settings, setSettings] = useState({ ...DEFAULT_MEMBER_SETTINGS });
  const [status, setStatus] = useState(null);
  const [isLoading, setIsLoading] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadFailed, setLoadFailed] = useState(false);

  // Ambil preferensi dan profil terbaru dari Supabase ketika halaman dibuka
  useEffect(() => {
    let isMounted = true;

    async function loadSettings() {
      try {
        const [savedSettings, profile] = await Promise.all([
          fetchCurrentMemberSettings(),
          fetchCurrentMemberProfile().catch(() => null),
        ]);

        if (!isMounted) return;

        setSettings(savedSettings);
        setMember(profile);
      } catch (error) {
        console.error("Gagal mengambil preferensi:", error);

        if (isMounted) {
          setLoadFailed(true);
          setStatus({
            type: "error",
            text:
              (error.message ||
                "Gagal memuat preferensi akun.") +
              " Muat ulang halaman untuk mencoba lagi.",
          });
        }
      } finally {
        if (isMounted) {
          setIsLoading(false);
        }
      }
    }

    loadSettings();

    return () => {
      isMounted = false;
    };
  }, []);

  const isBusy = isLoading || isSaving || loadFailed;

  function toggle(key) {
    if (isBusy) return;

    setSettings((current) => ({ ...current, [key]: !current[key] }));
    setStatus(null);
  }

  // Menyimpan preferensi ke Supabase
  async function saveSettings(event) {
    event.preventDefault();

    if (isBusy) return;

    setIsSaving(true);
    setStatus(null);

    try {
      const saved = await saveCurrentMemberSettings(settings);

      setSettings(saved);
      dispatchMemberSettingsUpdated(saved);

      setStatus({
        type: "success",
        text: "Preferensi berhasil disimpan.",
      });
    } catch (error) {
      console.error("Gagal menyimpan preferensi:", error);

      setStatus({
        type: "error",
        text:
          error.message ||
          "Gagal menyimpan preferensi. Silakan coba lagi.",
      });
    } finally {
      setIsSaving(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#f6f7f8] text-[#202326]">
      <MemberHeader />

      <div className="mx-auto max-w-[1000px] px-5 pb-14 pt-7 sm:px-8 sm:pt-10 lg:px-10 lg:pt-12">
        <div className="mb-5 flex items-center gap-2 text-sm font-semibold text-[#737a80]">
          <Link to="/dashboard" className="transition hover:text-[#f56600]">
            Dashboard
          </Link>
          <span aria-hidden="true">›</span>
          <span className="text-[#f56600]">Settings</span>
        </div>

        <p className="text-xs font-extrabold uppercase tracking-[0.16em] text-[#f56600]">
          Preferences
        </p>
        <h1 className="mt-2 text-3xl font-black tracking-tight sm:text-4xl">
          Settings
        </h1>
        <p className="mt-2 max-w-2xl text-sm leading-6 text-[#737a80] sm:text-base">
          Atur preferensi akun dan pemberitahuan BugarHub.
        </p>

        {isLoading && (
          <div className="mt-6 rounded-xl border border-[#e5e7e9] bg-white p-5 text-sm text-[#737a80]">
            Memuat preferensi akun...
          </div>
        )}

        <form
          onSubmit={saveSettings}
          className="mt-7 rounded-[24px] border border-[#e5e7e9] bg-white p-5 shadow-sm sm:p-7"
        >
          <div className="flex items-start gap-3 border-b border-[#eceeef] pb-5">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#fff0e5] text-[#f56600]">
              <Icon name="bell" />
            </span>
            <div>
              <h2 className="text-lg font-black">Notifikasi</h2>
              <p className="mt-1 text-sm text-[#7c8389]">
                Pilih jenis pemberitahuan yang ingin kamu terima.
              </p>
            </div>
          </div>

          <div className="divide-y divide-[#eceeef]">
            {preferenceItems.map((item) => (
              <label
                key={item.key}
                className={
                  "flex items-start gap-4 py-5 " +
                  (isBusy ? "cursor-not-allowed opacity-60" : "cursor-pointer")
                }
              >
                <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#f5f6f6] text-[#687179]">
                  <Icon name={item.icon} />
                </span>
                <span className="min-w-0 flex-1">
                  <span className="block text-sm font-bold text-[#30363b]">
                    {item.title}
                  </span>
                  <span className="mt-1 block text-sm leading-5 text-[#7a8085]">
                    {item.description}
                  </span>
                </span>
                <input
                  type="checkbox"
                  checked={Boolean(settings[item.key])}
                  onChange={() => toggle(item.key)}
                  disabled={isBusy}
                  className="mt-1 h-4 w-4 accent-[#ff6b00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff6b00]/40 disabled:cursor-not-allowed"
                />
              </label>
            ))}
          </div>

          {status && (
            <MemberNoticeCard
              tone={status.type === "error" ? "danger" : "success"}
              className="mt-4"
              compact
            >
              {status.text}
            </MemberNoticeCard>
          )}

          <div className="mt-5 flex justify-end border-t border-[#eceeef] pt-5">
            <button
              type="submit"
              disabled={isBusy}
              className="inline-flex h-11 items-center gap-2 rounded-xl bg-[#ff6b00] px-5 text-sm font-extrabold text-white transition hover:bg-[#ec6100] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#ff6b00]/25 disabled:cursor-not-allowed disabled:opacity-60"
            >
              <Icon name="save" className="h-4 w-4" />
              {isSaving ? "Saving..." : "Save Preferences"}
            </button>
          </div>
        </form>

        <section className="mt-5 rounded-[24px] border border-[#e5e7e9] bg-white p-5 shadow-sm sm:p-7">
          <div className="flex items-start gap-3">
            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-xl bg-[#fff0e5] text-[#f56600]">
              <Icon name="shield" />
            </span>
            <div>
              <h2 className="text-lg font-black">Account & Security</h2>
              <p className="mt-1 text-sm leading-6 text-[#7c8389]">
                Penggantian password, verifikasi akun, dan pengaturan keamanan lainnya akan tersedia pada pembaruan berikutnya.
              </p>
              {member && (
                <p className="mt-3 text-xs text-[#989ea3]">
                  Masuk sebagai {member.email || member.name}.
                </p>
              )}
            </div>
          </div>
        </section>

        <MemberNoticeCard tone="brand" icon="info" className="mt-5" compact>
          Pengaturan notifikasi disimpan pada akunmu dan langsung mengatur pemberitahuan pada ikon lonceng di bagian atas halaman, termasuk pengingat H-1 jam sebelum kelas dimulai.
        </MemberNoticeCard>
      </div>
    </main>
  );
}
