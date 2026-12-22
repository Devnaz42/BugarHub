import { useMemo, useState } from "react";
import { Link, useNavigate } from "react-router-dom";
import { useMemberNotifications } from "../hooks/useMemberNotifications";
import { syncPendingOrderToDraft } from "../hooks/usePendingMembershipOrder";

function BellSvg({ name = "bell", className = "h-5 w-5" }) {
  const paths = {
    bell: (
      <>
        <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
        <path d="M10 21h4" />
      </>
    ),
    calendar: (
      <>
        <rect x="3.5" y="5" width="17" height="15.5" rx="2.2" />
        <path d="M7.5 3v4M16.5 3v4M3.5 9.5h17" />
      </>
    ),
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3.5 2" />
      </>
    ),
    activity: <path d="M3 12h4l3-8 4 16 3-8h4" />,
    shield: (
      <>
        <path d="M12 22s8-4 8-11V5l-8-3-8 3v6c0 7 8 11 8 11Z" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
    bolt: <path d="m13 2-9 12h7l-1 8 10-13h-7l0-7Z" />,
    alert: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v5M12 16h.01" />
      </>
    ),
    settings: (
      <>
        <circle cx="12" cy="12" r="3" />
        <path d="m19.4 15 .1.1a1.8 1.8 0 0 1-2.5 2.5l-.1-.1a1.8 1.8 0 0 0-3 .9v.2a1.8 1.8 0 0 1-3.6 0v-.2a1.8 1.8 0 0 0-3-.9l-.1.1a1.8 1.8 0 0 1-2.5-2.5l.1-.1a1.8 1.8 0 0 0-.9-3H4a1.8 1.8 0 0 1 0-3.6h.2a1.8 1.8 0 0 0 .9-3l-.1-.1a1.8 1.8 0 0 1 2.5-2.5l.1.1a1.8 1.8 0 0 0 3-.9V2a1.8 1.8 0 0 1 3.6 0v.2a1.8 1.8 0 0 0 3 .9l.1-.1a1.8 1.8 0 0 1 2.5 2.5l-.1.1a1.8 1.8 0 0 0 .9 3h.2a1.8 1.8 0 0 1 0 3.6h-.2a1.8 1.8 0 0 0-.9 2.8Z" />
      </>
    ),
    check: <path d="m5 12 4 4L19 6" />,
  };

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.9"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {paths[name] || paths.bell}
    </svg>
  );
}

const filterTabs = [
  { id: "all", label: "Semua" },
  { id: "unread", label: "Belum dibaca" },
  { id: "schedule", label: "Jadwal" },
];

export default function MemberNotificationBell({
  member,
  pendingOrder,
  isOpen,
  onToggle,
  onClose,
  menuRef,
}) {
  const [activeFilter, setActiveFilter] = useState("all");
  const navigate = useNavigate();

  const {
    notifications,
    unreadCount,
    urgentUnreadCount,
    allPreferencesDisabled,
    isLoading,
    markAsRead,
    markAllAsRead,
  } = useMemberNotifications({ pendingOrder });

  const filteredNotifications = useMemo(() => {
    if (activeFilter === "unread") {
      return notifications.filter((item) => !item.isRead);
    }
    if (activeFilter === "schedule") {
      return notifications.filter((item) => item.category === "classReminders");
    }
    return notifications;
  }, [activeFilter, notifications]);

  function handleSelectNotification(item) {
    markAsRead(item.id);
    onClose();

    if (item.pendingOrder) {
      const targetRoute = syncPendingOrderToDraft(member, item.pendingOrder);
      navigate(targetRoute || "/membership");
      return;
    }

    if (item.to) {
      navigate(item.to);
    }
  }

  const badgeCountLabel = unreadCount > 9 ? "9+" : String(unreadCount);

  return (
    <div className="relative shrink-0" ref={menuRef}>
      <button
        type="button"
        aria-haspopup="dialog"
        aria-expanded={isOpen}
        aria-label={
          unreadCount > 0
            ? `Buka notifikasi (${unreadCount} belum dibaca)`
            : "Buka notifikasi"
        }
        onClick={onToggle}
        className={`relative flex h-10 w-10 items-center justify-center rounded-full border bg-white text-[#202326] shadow-sm transition hover:border-[#ffc49e] hover:text-[#ff6b00] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#ff6b00]/20 sm:h-11 sm:w-11 ${
          isOpen
            ? "border-[#ffc49e] text-[#ff6b00] ring-2 ring-[#ff6b00]/10"
            : "border-[#e6e7e8]"
        }`}
      >
        <BellSvg name="bell" className="h-[19px] w-[19px]" />

        {unreadCount > 0 && (
          <span className="pointer-events-none absolute -right-0.5 -top-0.5 flex h-[19px] min-w-[19px] items-center justify-center">
            {urgentUnreadCount > 0 && (
              <span className="absolute inline-flex h-full w-full animate-ping rounded-full bg-[#ff6b00]/45" />
            )}
            <span className="relative inline-flex h-[19px] min-w-[19px] items-center justify-center rounded-full bg-[#ff6b00] px-1 text-[10px] font-extrabold leading-none text-white shadow-[0_2px_6px_rgba(255,107,0,0.4)]">
              {badgeCountLabel}
            </span>
          </span>
        )}
      </button>

      {isOpen && (
        <section
          role="dialog"
          aria-label="Pusat notifikasi member"
          className="fixed inset-x-3 top-[64px] z-[70] flex max-h-[calc(100dvh-5rem)] flex-col overflow-hidden rounded-[22px] border border-[#e8e8e8] bg-white shadow-[0_22px_65px_rgba(20,25,30,0.20)] sm:absolute sm:inset-x-auto sm:right-0 sm:top-full sm:mt-3 sm:max-h-none sm:w-[370px]"
        >
          {/* Header */}
          <div className="flex items-center justify-between gap-2 border-b border-[#eceeef] px-4 py-3.5 sm:px-5">
            <div className="flex items-center gap-2">
              <h2 className="text-sm font-extrabold text-[#191c1e] sm:text-base">
                Notifikasi
              </h2>
              {unreadCount > 0 && (
                <span className="rounded-full bg-[#ff6b00] px-2 py-0.5 text-[11px] font-bold text-white">
                  {unreadCount} baru
                </span>
              )}
            </div>

            {unreadCount > 0 && (
              <button
                type="button"
                onClick={markAllAsRead}
                className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-xs font-bold text-[#697077] transition hover:bg-[#f4f5f7] hover:text-[#191c1e]"
              >
                <BellSvg name="check" className="h-3.5 w-3.5" />
                Tandai dibaca
              </button>
            )}
          </div>

          {/* Filter Tabs */}
          <div className="flex items-center gap-1.5 border-b border-[#f0f1f3] bg-[#fafbfc] px-4 py-2.5 sm:px-5">
            {filterTabs.map((tab) => {
              const active = activeFilter === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  onClick={() => setActiveFilter(tab.id)}
                  className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                    active
                      ? "bg-[#191c1e] text-white"
                      : "bg-white text-[#697077] ring-1 ring-[#e6e8eb] hover:text-[#191c1e]"
                  }`}
                >
                  {tab.label}
                </button>
              );
            })}
          </div>

          {/* Notification List */}
          <div className="min-h-0 flex-1 divide-y divide-[#f1f2f4] overflow-y-auto sm:max-h-[390px]">
            {isLoading ? (
              <div className="px-5 py-8 text-center text-xs font-medium text-[#7a8085]">
                Memuat notifikasi...
              </div>
            ) : allPreferencesDisabled ? (
              <div className="px-5 py-8 text-center">
                <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#f4f5f7] text-[#697077]">
                  <BellSvg name="bell" className="h-5 w-5" />
                </span>
                <p className="mt-3 text-sm font-bold text-[#191c1e]">
                  Notifikasi dinonaktifkan
                </p>
                <p className="mt-1 text-xs leading-5 text-[#7a8085]">
                  Aktifkan pengingat kelas atau pemberitahuan akun di halaman Settings untuk menerima notifikasi di sini.
                </p>
              </div>
            ) : filteredNotifications.length === 0 ? (
              <div className="px-5 py-8 text-center">
                <span className="mx-auto flex h-11 w-11 items-center justify-center rounded-full bg-[#f4f5f7] text-[#ff6b00]">
                  <BellSvg name="bell" className="h-5 w-5" />
                </span>
                <p className="mt-3 text-sm font-bold text-[#191c1e]">
                  {activeFilter === "unread"
                    ? "Semua notifikasi sudah dibaca"
                    : activeFilter === "schedule"
                      ? "Belum ada pengingat jadwal"
                      : "Belum ada notifikasi"}
                </p>
                <p className="mt-1 text-xs leading-5 text-[#7a8085]">
                  {activeFilter === "schedule"
                    ? "Saat kamu mendaftar kelas, pengingat jadwal termasuk H-1 jam sebelum kelas akan muncul otomatis di sini."
                    : "Pengingat kelas H-1 jam dan informasi penting akunmu akan muncul otomatis di sini."}
                </p>
              </div>
            ) : (
              filteredNotifications.map((item) => {
                const badgeClass =
                  item.badgeTone === "active"
                    ? "bg-[#ff6b00] text-white shadow-[0_2px_6px_rgba(255,107,0,0.28)]"
                    : item.badgeTone === "brand"
                      ? "bg-[#191c1e] text-white"
                      : "bg-[#f1f2f4] text-[#525860]";

                return (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleSelectNotification(item)}
                    className={`flex w-full items-start gap-3 px-4 py-3.5 text-left transition hover:bg-[#faf7f4] sm:px-5 ${
                      item.isRead ? "bg-white" : "bg-[#fffaf6]"
                    }`}
                  >
                    <span
                      className={`mt-0.5 flex h-9 w-9 shrink-0 items-center justify-center rounded-full ${
                        item.urgent
                          ? "bg-[#fff0e5] text-[#ff6b00]"
                          : "bg-[#f4f5f7] text-[#525860]"
                      }`}
                    >
                      <BellSvg name={item.icon} className="h-4 w-4" />
                    </span>

                    <div className="min-w-0 flex-1">
                      <div className="flex flex-wrap items-center gap-1.5">
                        <span
                          className={`inline-flex items-center rounded-full px-2 py-0.5 text-[10px] font-bold ${badgeClass}`}
                        >
                          {item.badge}
                        </span>
                        {!item.isRead && (
                          <span
                            aria-label="Belum dibaca"
                            className="h-2 w-2 rounded-full bg-[#ff6b00]"
                          />
                        )}
                      </div>

                      <p
                        className={`mt-1.5 text-xs leading-5 sm:text-sm ${
                          item.isRead
                            ? "font-semibold text-[#30363b]"
                            : "font-bold text-[#191c1e]"
                        }`}
                      >
                        {item.title}
                      </p>
                      <p className="mt-0.5 text-xs leading-5 text-[#697077]">
                        {item.message}
                      </p>
                    </div>
                  </button>
                );
              })
            )}
          </div>

          {/* Footer */}
          <div className="border-t border-[#eceeef] bg-[#fafbfc] px-4 py-2.5 sm:px-5">
            <Link
              to="/settings"
              onClick={onClose}
              className="flex items-center justify-center gap-1.5 rounded-xl py-1.5 text-xs font-bold text-[#191c1e] transition hover:text-[#ff6b00]"
            >
              <BellSvg name="settings" className="h-3.5 w-3.5" />
              Atur preferensi notifikasi
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
