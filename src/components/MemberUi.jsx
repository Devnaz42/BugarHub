function UiIcon({ name, className = "h-4 w-4" }) {
  const paths = {
    clock: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 7v5l3.5 2" />
      </>
    ),
    calendar: (
      <>
        <rect x="3.5" y="5" width="17" height="15.5" rx="2.2" />
        <path d="M7.5 3v4M16.5 3v4M3.5 9.5h17" />
      </>
    ),
    shield: (
      <>
        <path d="M12 3 19 6v5c0 4.5-2.8 7.7-7 10-4.2-2.3-7-5.5-7-10V6l7-3Z" />
        <path d="m9 12 2 2 4-4" />
      </>
    ),
    user: (
      <>
        <circle cx="12" cy="8" r="3.4" />
        <path d="M5 20c.4-3.5 2.9-5.4 7-5.4s6.6 1.9 7 5.4" />
      </>
    ),
    bolt: <path d="m13 2-9 12h7l-1 8 10-13h-7l0-7Z" />,
    check: <path d="m5 12 4 4L19 6" />,
    info: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 11v5M12 8h.01" />
      </>
    ),
    alert: (
      <>
        <circle cx="12" cy="12" r="9" />
        <path d="M12 8v5M12 16h.01" />
      </>
    ),
    close: <path d="m6 6 12 12M18 6 6 18" />,
  };

  return (
    <svg
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      {paths[name] || paths.info}
    </svg>
  );
}

const badgeTones = {
  brand: {
    shell: "border-[#e6e8eb] bg-white text-[#202326]",
    iconBox: "bg-[#fff1e6] text-[#ff6b00]",
  },
  dark: {
    shell: "border-[#2a2f34] bg-[#191c1e] text-white",
    iconBox: "bg-[#ff6b00] text-white",
  },
  muted: {
    shell: "border-[#e6e8eb] bg-white text-[#4b5359]",
    iconBox: "bg-[#f3f4f6] text-[#697077]",
  },
};

/**
 * Modern icon chip aligned with BugarHub's white/charcoal/orange visual language.
 */
export function MemberBadgeChip({
  icon = "clock",
  label,
  tone = "brand",
  className = "",
}) {
  const styles = badgeTones[tone] || badgeTones.brand;

  return (
    <div
      className={`inline-flex shrink-0 items-center gap-2.5 self-start rounded-xl border px-3.5 py-2 text-xs font-bold shadow-[0_2px_10px_rgba(16,24,40,0.04)] sm:text-sm md:self-auto ${styles.shell} ${className}`}
    >
      <span
        className={`flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${styles.iconBox}`}
      >
        <UiIcon name={icon} className="h-4 w-4" />
      </span>
      <span>{label}</span>
    </div>
  );
}

const noticeTones = {
  brand: {
    card: "border-[#e6e8eb] border-l-4 border-l-[#ff6b00] bg-white text-[#202326]",
    iconBox: "bg-[#fff1e6] text-[#ff6b00]",
    defaultIcon: "info",
  },
  success: {
    card: "border-[#e6e8eb] border-l-4 border-l-[#191c1e] bg-white text-[#202326]",
    iconBox: "bg-[#191c1e] text-[#ff6b00]",
    defaultIcon: "check",
  },
  danger: {
    card: "border-[#f3d2d5] border-l-4 border-l-[#e5484d] bg-white text-[#202326]",
    iconBox: "bg-[#fff0f1] text-[#d92d20]",
    defaultIcon: "alert",
  },
};

/**
 * Modern notice/alert card replacing legacy flat pastel full-width bars.
 */
export function MemberNoticeCard({
  tone = "brand",
  icon,
  title,
  children,
  action = null,
  onDismiss = null,
  role = "status",
  className = "",
  compact = false,
}) {
  const styles = noticeTones[tone] || noticeTones.brand;
  const resolvedIcon = icon || styles.defaultIcon;

  return (
    <div
      role={role}
      className={`flex items-start gap-3 rounded-2xl border shadow-[0_4px_16px_rgba(16,24,40,0.04)] ${compact ? "p-3.5" : "p-4 sm:px-5"} ${styles.card} ${className}`}
    >
      <span
        className={`flex shrink-0 items-center justify-center rounded-xl ${compact ? "h-8 w-8" : "h-9 w-9"} ${styles.iconBox}`}
      >
        <UiIcon name={resolvedIcon} className={compact ? "h-4 w-4" : "h-[18px] w-[18px]"} />
      </span>

      <div className="min-w-0 flex-1 text-left">
        {title && (
          <p className={`font-extrabold text-[#202326] ${compact ? "text-xs" : "text-sm"}`}>
            {title}
          </p>
        )}
        {children && (
          <div className={`leading-6 text-[#555d65] ${title ? "mt-0.5" : ""} ${compact ? "text-xs" : "text-sm"}`}>
            {children}
          </div>
        )}
        {action && <div className="mt-2.5">{action}</div>}
      </div>

      {onDismiss && (
        <button
          type="button"
          onClick={onDismiss}
          aria-label="Tutup pemberitahuan"
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-lg text-[#7b838b] transition hover:bg-[#f3f4f6] hover:text-[#202326]"
        >
          <UiIcon name="close" className="h-4 w-4" />
        </button>
      )}
    </div>
  );
}
