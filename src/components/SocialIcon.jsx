/**
 * Renders a crisp vector icon for BugarHub's social and contact channels.
 */
export default function SocialIcon({ name, className = "h-4 w-4 shrink-0" }) {
  const key = String(name || "").toLowerCase();

  if (key === "whatsapp") {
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
        <path d="M21 11.5a8.5 8.5 0 0 1-12.5 7.5L4 20l1.1-4.3A8.5 8.5 0 1 1 21 11.5Z" />
        <path d="M9.6 8.8c.2-.4.4-.4.7-.4h.6c.2 0 .4.1.5.4l.7 1.6c.1.3.1.5-.1.7l-.5.6c-.1.1-.2.3-.1.5.4.8 1.2 1.6 2 2 .2.1.4 0 .5-.1l.6-.5c.2-.2.4-.2.7-.1l1.6.7c.3.1.4.3.4.5v.6c0 .3 0 .5-.4.7-.6.4-1.5.6-2.5.2-1.8-.6-3.7-2.5-4.3-4.3-.4-1-.2-1.9.2-2.5Z" />
      </svg>
    );
  }

  if (key === "instagram") {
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
        <rect x="3" y="3" width="18" height="18" rx="5" />
        <circle cx="12" cy="12" r="4" />
        <circle cx="17.5" cy="6.5" r="1" fill="currentColor" stroke="none" />
      </svg>
    );
  }

  if (key === "tiktok") {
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
        <path d="M9 12a4 4 0 1 0 4 4V4a5 5 0 0 0 5 5" />
      </svg>
    );
  }

  if (key === "youtube") {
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
        <rect x="2.5" y="5" width="19" height="14" rx="4" />
        <path d="m10 9 5.5 3-5.5 3V9Z" fill="currentColor" stroke="none" />
      </svg>
    );
  }

  return null;
}
