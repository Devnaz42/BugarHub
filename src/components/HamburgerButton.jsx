export default function HamburgerButton({
  open = false,
  onClick,
  className = "",
  ariaLabel = "Buka menu navigasi",
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      aria-label={ariaLabel}
      aria-expanded={open}
      className={`group relative inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-full transition-all duration-200 focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#ff6b00]/20 active:scale-95 ${
        open
          ? "bg-[#fff0e5] text-[#ff6b00]"
          : "bg-[#f4f5f7] text-[#202326] hover:bg-[#fff0e5] hover:text-[#ff6b00]"
      } ${className}`}
    >
      <span className="flex h-[15px] w-[18px] flex-col items-start justify-between" aria-hidden="true">
        <span
          className={`block h-[2px] rounded-full bg-current transition-all duration-200 ${
            open ? "w-[18px] translate-y-[6.5px] rotate-45" : "w-[18px]"
          }`}
        />
        <span
          className={`block h-[2px] rounded-full bg-current transition-all duration-200 ${
            open
              ? "w-0 opacity-0"
              : "w-[12px] bg-[#ff6b00] group-hover:w-[18px]"
          }`}
        />
        <span
          className={`block h-[2px] rounded-full bg-current transition-all duration-200 ${
            open ? "w-[18px] -translate-y-[6.5px] -rotate-45" : "w-[15px] group-hover:w-[18px]"
          }`}
        />
      </span>
    </button>
  );
}
