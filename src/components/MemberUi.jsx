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
      strokeWidth="2.1"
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
    shell: "bg-white text-[#191c1e] border border-[#eceeef] shadow-[0_2px_10px_rgba(16,24,40,0.03)]",
    iconBox: "bg-[#f4f5f7] text-[#ff6b00]",
  },
  dark: {
    shell: "bg-[#191c1e] text-white border border-transparent",
    iconBox: "bg-white/10 text-[#ff6b00]",
  },
  muted: {
    shell: "bg-[#f3f4f6] text-[#525860] border border-transparent",
    iconBox: "bg-white text-[#737a80]",
  },
};

/**
 * Bento Minimal info chip (white surface, subtle neutral icon circle).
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
      className={`inline-flex shrink-0 items-center gap-2 self-start rounded-full px-3 py-1.5 text-xs font-semibold sm:text-sm md:self-auto ${styles.shell} ${className}`}
    >
      <span
        className={`flex h-6 w-6 shrink-0 items-center justify-center rounded-full ${styles.iconBox}`}
      >
        <UiIcon name={icon} className="h-3.5 w-3.5" />
      </span>
      <span>{label}</span>
    </div>
  );
}

const statusPillTones = {
  active: {
    shell: "bg-gradient-to-r from-[#ff6b00] to-[#f25c00] text-white shadow-[0_2px_10px_rgba(255,107,0,0.28)]",
    icon: "check",
    iconClass: "text-white",
  },
  darkActive: {
    shell: "bg-[#ff6b00] text-white shadow-[0_2px_10px_rgba(255,107,0,0.3)]",
    icon: null,
    iconClass: "",
  },
  brand: {
    shell: "bg-[#191c1e] text-white",
    icon: "clock",
    iconClass: "text-[#ff6b00]",
  },
  muted: {
    shell: "bg-[#eef0f3] text-[#697077]",
    icon: null,
    iconClass: "",
  },
  darkMuted: {
    shell: "bg-white/10 text-white/80",
    icon: null,
    iconClass: "",
  },
};

/**
 * BugarHub Orange Focus status pill: high-contrast brand pill so active state captures focus immediately.
 */
export function MemberStatusPill({
  label,
  tone = "active",
  size = "sm",
  icon = undefined,
  showDot = true,
  className = "",
}) {
  const styles = statusPillTones[tone] || statusPillTones.active;
  const resolvedIcon = icon !== undefined ? icon : styles.icon;
  const sizeClass =
    size === "xs"
      ? "px-2.5 py-0.5 text-[11px]"
      : size === "md"
        ? "px-3 py-1.5 text-xs sm:text-sm"
        : "px-3 py-1 text-xs";

  return (
    <span
      className={`inline-flex shrink-0 items-center gap-1.5 rounded-full font-semibold ${sizeClass} ${styles.shell} ${className}`}
    >
      {showDot && resolvedIcon && (
        <UiIcon name={resolvedIcon} className={`h-3.5 w-3.5 shrink-0 ${styles.iconClass}`} />
      )}
      {label}
    </span>
  );
}

const noticeTones = {
  brand: {
    card: "bg-white border border-[#eceeef] text-[#191c1e] shadow-[0_2px_10px_rgba(16,24,40,0.03)]",
    iconBox: "bg-[#f4f5f7] text-[#ff6b00]",
    defaultIcon: "clock",
  },
  success: {
    card: "bg-white border border-[#eceeef] text-[#191c1e] shadow-[0_2px_10px_rgba(16,24,40,0.03)]",
    iconBox: "bg-[#f4f5f7] text-[#ff6b00]",
    defaultIcon: "check",
  },
  danger: {
    card: "bg-white border border-[#f2dede] text-[#191c1e] shadow-[0_2px_10px_rgba(16,24,40,0.03)]",
    iconBox: "bg-[#fef2f2] text-[#dc2626]",
    defaultIcon: "alert",
  },
};

/**
 * Bento Minimal calm notification card without heavy borders or gradients.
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
      className={`flex items-start gap-3.5 rounded-2xl ${compact ? "p-3.5" : "p-4 sm:px-5 sm:py-4"} ${styles.card} ${className}`}
    >
      <span
        className={`flex shrink-0 items-center justify-center rounded-full ${compact ? "h-8 w-8" : "h-9 w-9"} ${styles.iconBox}`}
      >
        <UiIcon name={resolvedIcon} className="h-4 w-4" />
      </span>

      <div className="min-w-0 flex-1 text-left">
        {title && (
          <p className={`font-bold text-[#191c1e] ${compact ? "text-xs" : "text-sm"}`}>
            {title}
          </p>
        )}
        {children && (
          <div className={`leading-6 text-[#697077] ${title ? "mt-0.5" : ""} ${compact ? "text-xs" : "text-sm"}`}>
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
          className="flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-[#f4f5f7] text-[#697077] transition hover:bg-[#e7e9ec] hover:text-[#191c1e]"
        >
          <UiIcon name="close" className="h-3.5 w-3.5" />
        </button>
      )}
    </div>
  );
}
