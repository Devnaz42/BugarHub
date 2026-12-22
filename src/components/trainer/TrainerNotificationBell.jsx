import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { useNavigate } from "react-router-dom";
import { apiRequest } from "../../lib/apiClient";
import { getStaffSession } from "../../utils/staffSession";

const POLL_INTERVAL_MS = 45000;
const READ_STATE_PREFIX = "bugarhub-trainer-notifications-read:";
const POPOVER_WIDTH = 380;
const POPOVER_Z_INDEX = 2147483000;

const TYPE_STYLE = {
  profile_approved: "bg-emerald-50 text-emerald-700",
  profile_rejected: "bg-red-50 text-red-600",
  permission_approved: "bg-emerald-50 text-emerald-700",
  permission_rejected: "bg-red-50 text-red-600",
  booking_new: "bg-[#fff1e7] text-[#e85f00]",
  cancellation_pending: "bg-amber-50 text-amber-700",
  booking_cancelled: "bg-slate-100 text-slate-600",
  cancellation_rejected: "bg-blue-50 text-blue-700",
  class_member_joined: "bg-[#fff1e7] text-[#e85f00]",
  class_member_cancelled: "bg-slate-100 text-slate-600",
  class_published: "bg-emerald-50 text-emerald-700",
  class_cancelled: "bg-red-50 text-red-600",
};

function BellIcon({ className = "h-[17px] w-[17px]" }) {
  return (
    <svg viewBox="0 0 24 24" className={className} fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M18 8a6 6 0 0 0-12 0c0 7-3 7-3 9h18c0-2-3-2-3-9" />
      <path d="M10 21h4" />
    </svg>
  );
}

function readKey(trainerId) {
  return READ_STATE_PREFIX + (trainerId || "unknown");
}

function loadReadIds(trainerId) {
  try {
    const raw = window.localStorage.getItem(readKey(trainerId));
    const parsed = raw ? JSON.parse(raw) : [];
    return new Set(Array.isArray(parsed) ? parsed.map(String) : []);
  } catch {
    return new Set();
  }
}

function saveReadIds(trainerId, ids) {
  try {
    // Batasi ukuran agar tidak tumbuh tanpa batas.
    const list = Array.from(ids).slice(-500);
    window.localStorage.setItem(readKey(trainerId), JSON.stringify(list));
  } catch {
    /* Storage mungkin tidak tersedia. */
  }
}

function formatWhen(value) {
  if (!value) return "";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const diffMs = Date.now() - date.getTime();
  const minutes = Math.round(diffMs / 60000);
  if (minutes >= 0 && minutes < 1) return "Baru saja";
  if (minutes >= 1 && minutes < 60) return minutes + " menit lalu";
  const hours = Math.round(minutes / 60);
  if (hours >= 1 && hours < 24) return hours + " jam lalu";
  return date.toLocaleString("id-ID", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
}

export default function TrainerNotificationBell({ compact = false }) {
  const navigate = useNavigate();
  const trainerId = String(getStaffSession()?.id || "");
  const [open, setOpen] = useState(false);
  const [items, setItems] = useState([]);
  const [readIds, setReadIds] = useState(() => loadReadIds(trainerId));
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [position, setPosition] = useState(null);
  const buttonRef = useRef(null);
  const popoverRef = useRef(null);

  const refresh = useCallback(async () => {
    try {
      const data = await apiRequest("/trainer/notifications");
      setItems(Array.isArray(data?.notifications) ? data.notifications : []);
      setError("");
    } catch (loadError) {
      setError(loadError.message || "Notifikasi gagal dimuat.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    const initialTimer = window.setTimeout(() => { void refresh(); }, 0);
    const pollId = window.setInterval(() => {
      if (document.visibilityState === "visible") void refresh();
    }, POLL_INTERVAL_MS);
    const onFocus = () => { void refresh(); };
    window.addEventListener("focus", onFocus);
    return () => {
      window.clearTimeout(initialTimer);
      window.clearInterval(pollId);
      window.removeEventListener("focus", onFocus);
    };
  }, [refresh]);

  const updatePosition = useCallback(() => {
    const button = buttonRef.current;
    if (!button) return;
    const rect = button.getBoundingClientRect();
    const viewportWidth = window.innerWidth;
    const viewportHeight = window.innerHeight;
    const width = Math.min(POPOVER_WIDTH, viewportWidth - 24);
    const isDesktop = viewportWidth >= 768;

    if (isDesktop && !compact) {
      const left = Math.min(rect.right + 12, viewportWidth - width - 12);
      const bottom = Math.max(12, viewportHeight - rect.bottom - 8);
      setPosition({ left, bottom, width, maxHeight: Math.max(240, viewportHeight - bottom - 16) });
    } else {
      const left = Math.max(12, Math.min(rect.right - width, viewportWidth - width - 12));
      const top = rect.bottom + 8;
      setPosition({ left, top, width, maxHeight: Math.max(240, viewportHeight - top - 16) });
    }
  }, [compact]);

  useLayoutEffect(() => {
    if (!open) return undefined;
    updatePosition();
    window.addEventListener("resize", updatePosition);
    window.addEventListener("scroll", updatePosition, true);
    return () => {
      window.removeEventListener("resize", updatePosition);
      window.removeEventListener("scroll", updatePosition, true);
    };
  }, [open, updatePosition]);

  useEffect(() => {
    if (!open) return undefined;
    const onPointerDown = (event) => {
      if (popoverRef.current?.contains(event.target) || buttonRef.current?.contains(event.target)) return;
      setOpen(false);
    };
    const onKeyDown = (event) => { if (event.key === "Escape") setOpen(false); };
    document.addEventListener("pointerdown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("pointerdown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const unreadCount = useMemo(
    () => items.filter((item) => !readIds.has(String(item.id))).length,
    [items, readIds],
  );

  const persistRead = (next) => {
    setReadIds(next);
    saveReadIds(trainerId, next);
  };

  const markRead = (id) => {
    if (readIds.has(String(id))) return;
    const next = new Set(readIds);
    next.add(String(id));
    persistRead(next);
  };

  const markAllRead = () => {
    const next = new Set(readIds);
    items.forEach((item) => next.add(String(item.id)));
    persistRead(next);
  };

  const toggle = () => {
    setOpen((value) => {
      if (!value) void refresh();
      return !value;
    });
  };

  const openItem = (item) => {
    markRead(item.id);
    setOpen(false);
    if (item.to) navigate(item.to);
  };

  const badgeLabel = unreadCount > 9 ? "9+" : String(unreadCount);

  const popover = open && position ? createPortal(
    <section
      ref={popoverRef}
      role="dialog"
      aria-label="Notifikasi PT / Coach"
      style={{
        position: "fixed",
        left: position.left,
        top: position.top,
        bottom: position.bottom,
        width: position.width,
        maxHeight: position.maxHeight,
        zIndex: POPOVER_Z_INDEX,
      }}
      className="flex flex-col overflow-hidden rounded-2xl border border-[#e5e9ef] bg-white shadow-[0_18px_60px_rgba(25,39,58,0.2)]"
    >
      <header className="flex items-start justify-between gap-3 border-b border-[#edf0f4] px-4 py-3.5">
        <div>
          <h2 className="text-sm font-extrabold text-[#263346]">Notifikasi PT / Coach</h2>
          <p className="mt-1 text-xs text-[#7b899e]">Keputusan Admin, booking PT, dan aktivitas kelasmu.</p>
        </div>
        <span className="shrink-0 rounded-full bg-[#fff1e7] px-2.5 py-1 text-[10px] font-bold text-[#e85f00]">{unreadCount} belum dibaca</span>
      </header>

      {unreadCount > 0 && (
        <div className="flex justify-end border-b border-[#edf0f4] px-4 py-2">
          <button type="button" onClick={markAllRead} className="text-xs font-bold text-[#e85f00] hover:underline">
            Tandai semua dibaca
          </button>
        </div>
      )}

      {error && (
        <p role="alert" className="mx-4 mt-3 rounded-lg border border-[#fecdd3] bg-[#fff1f2] px-3 py-2 text-xs text-[#b42318]">{error}</p>
      )}

      <div className="min-h-0 flex-1 space-y-2 overflow-y-auto p-3">
        {loading && items.length === 0 ? (
          <p className="px-2 py-8 text-center text-sm text-[#8a97aa]">Memuat notifikasi...</p>
        ) : items.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#dfe5ed] px-4 py-8 text-center">
            <span className="mx-auto flex h-10 w-10 items-center justify-center rounded-full bg-[#f4f6f9] text-[#8a97aa]"><BellIcon className="h-5 w-5" /></span>
            <p className="mt-3 text-sm font-semibold text-[#344155]">Belum ada notifikasi</p>
            <p className="mt-1 text-xs text-[#8a97aa]">Aktivitas terbaru untukmu akan muncul di sini.</p>
          </div>
        ) : items.map((item) => {
          const unread = !readIds.has(String(item.id));
          return (
            <button
              type="button"
              key={item.id}
              onClick={() => openItem(item)}
              className={"block w-full rounded-xl border p-3 text-left transition hover:border-[#ffd4b3] " + (unread ? "border-[#ffe0ca] bg-[#fffaf6]" : "border-[#e5e9ef] bg-white")}
            >
              <div className="flex items-start gap-2.5">
                <span className={"mt-0.5 flex h-8 w-8 shrink-0 items-center justify-center rounded-full " + (TYPE_STYLE[item.type] || "bg-[#f4f6f9] text-[#738198]")}>
                  <BellIcon className="h-4 w-4" />
                </span>
                <div className="min-w-0 flex-1">
                  <div className="flex items-start justify-between gap-2">
                    <p className={"text-sm leading-5 text-[#263346] " + (unread ? "font-extrabold" : "font-semibold")}>{item.title}</p>
                    {unread && <span className="mt-1.5 h-2 w-2 shrink-0 rounded-full bg-[#ff6b00]" aria-label="Belum dibaca" />}
                  </div>
                  <p className="mt-0.5 text-xs leading-5 text-[#526177]">{item.message}</p>
                  {item.note && (
                    <p className="mt-1.5 rounded-lg bg-[#f8fafc] px-2.5 py-1.5 text-[11px] leading-4 text-[#7b4a2a]">Catatan: {item.note}</p>
                  )}
                  <p className="mt-1.5 text-[10px] text-[#8a97aa]">{formatWhen(item.createdAt)}</p>
                </div>
              </div>
            </button>
          );
        })}
      </div>

      <footer className="border-t border-[#edf0f4] bg-[#fafbfc] px-4 py-2.5 text-[10px] text-[#8a97aa]">Menampilkan aktivitas 60 hari terakhir.</footer>
    </section>,
    document.body,
  ) : null;

  return (
    <div className={compact ? "relative shrink-0" : "relative shrink-0"}>
      <button
        ref={buttonRef}
        type="button"
        onClick={toggle}
        aria-label={unreadCount > 0 ? "Notifikasi PT / Coach (" + unreadCount + " belum dibaca)" : "Notifikasi PT / Coach"}
        aria-expanded={open}
        aria-haspopup="dialog"
        className="relative inline-flex h-9 w-9 items-center justify-center rounded-lg border border-[#e5e9ef] bg-white text-[#718096] transition hover:border-[#ffd4b3] hover:bg-[#fff8f3] hover:text-[#e85f00] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#ff6b00]"
      >
        <BellIcon />
        {unreadCount > 0 && (
          <span className="absolute -right-1 -top-1 flex h-[18px] min-w-[18px] items-center justify-center rounded-full bg-red-500 px-1 text-[10px] font-bold leading-none text-white ring-2 ring-white">
            {badgeLabel}
          </span>
        )}
      </button>
      {popover}
    </div>
  );
}
