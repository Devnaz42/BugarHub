import { useEffect, useRef, useState } from "react";

function PaymentBrandLogo({ id }) {
  switch (id) {
    case "BCA":
      return (
        <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-lg border border-[#dbe7f6] bg-[#eef5ff] px-1">
          <svg viewBox="0 0 48 24" className="h-5 w-10" aria-hidden="true">
            <rect width="48" height="24" rx="4" fill="#00529C" />
            <text
              x="24"
              y="15.5"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="10"
              fontWeight="800"
              fontFamily="system-ui, sans-serif"
            >
              BCA
            </text>
          </svg>
        </span>
      );

    case "Mandiri":
      return (
        <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-lg border border-[#d9e5f5] bg-[#f2f7ff] px-1">
          <svg viewBox="0 0 48 24" className="h-5 w-10" aria-hidden="true">
            <rect width="48" height="24" rx="4" fill="#003D79" />
            <path d="M6 16.5C15 11.5 29 11.5 42 15.5" stroke="#FFB700" strokeWidth="2.4" fill="none" strokeLinecap="round" />
            <text
              x="24"
              y="12"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="7.2"
              fontWeight="800"
              fontFamily="system-ui, sans-serif"
            >
              mandiri
            </text>
          </svg>
        </span>
      );

    case "BRI":
      return (
        <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-lg border border-[#dbe7f6] bg-[#eef5ff] px-1">
          <svg viewBox="0 0 48 24" className="h-5 w-10" aria-hidden="true">
            <rect width="48" height="24" rx="4" fill="#00529C" />
            <rect x="4" y="4" width="12" height="16" rx="2" fill="#FFFFFF" />
            <text
              x="10"
              y="15"
              textAnchor="middle"
              fill="#00529C"
              fontSize="8"
              fontWeight="900"
              fontFamily="system-ui, sans-serif"
            >
              B
            </text>
            <text
              x="31"
              y="15.5"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="10"
              fontWeight="800"
              fontFamily="system-ui, sans-serif"
            >
              BRI
            </text>
          </svg>
        </span>
      );

    case "BNI":
      return (
        <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-lg border border-[#fde1d3] bg-[#fff4ee] px-1">
          <svg viewBox="0 0 48 24" className="h-5 w-10" aria-hidden="true">
            <rect width="48" height="24" rx="4" fill="#005E6A" />
            <rect x="29" y="0" width="19" height="24" rx="4" fill="#F15A22" />
            <text
              x="17"
              y="15.5"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="9.5"
              fontWeight="800"
              fontFamily="system-ui, sans-serif"
            >
              BNI
            </text>
            <text
              x="38"
              y="15"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="7"
              fontWeight="800"
              fontFamily="system-ui, sans-serif"
            >
              46
            </text>
          </svg>
        </span>
      );

    case "Permata":
      return (
        <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-lg border border-[#d6efe3] bg-[#eefbf4] px-1">
          <svg viewBox="0 0 48 24" className="h-5 w-10" aria-hidden="true">
            <rect width="48" height="24" rx="4" fill="#008B4B" />
            <polygon points="10,6 15,12 10,18 5,12" fill="#A6CE39" />
            <text
              x="31"
              y="14.8"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="6.5"
              fontWeight="800"
              fontFamily="system-ui, sans-serif"
            >
              Permata
            </text>
          </svg>
        </span>
      );

    case "CIMB":
      return (
        <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-lg border border-[#f5d5da] bg-[#fdf2f4] px-1">
          <svg viewBox="0 0 48 24" className="h-5 w-10" aria-hidden="true">
            <rect width="48" height="24" rx="4" fill="#7A0019" />
            <polygon points="7,7 14,12 7,17" fill="#ED1C24" />
            <text
              x="30"
              y="15"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="8.2"
              fontWeight="800"
              fontFamily="system-ui, sans-serif"
            >
              CIMB
            </text>
          </svg>
        </span>
      );

    case "BSI":
      return (
        <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-lg border border-[#d2f2ef] bg-[#eefbfa] px-1">
          <svg viewBox="0 0 48 24" className="h-5 w-10" aria-hidden="true">
            <rect width="48" height="24" rx="4" fill="#00A39D" />
            <circle cx="38" cy="7.5" r="2.5" fill="#F8AD3C" />
            <text
              x="21"
              y="15.5"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="10"
              fontWeight="800"
              fontFamily="system-ui, sans-serif"
            >
              BSI
            </text>
          </svg>
        </span>
      );

    case "Danamon":
      return (
        <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-lg border border-[#fde4cf] bg-[#fff5eb] px-1">
          <svg viewBox="0 0 48 24" className="h-5 w-10" aria-hidden="true">
            <rect width="48" height="24" rx="4" fill="#F37021" />
            <rect x="0" y="17" width="48" height="7" fill="#007A3E" />
            <text
              x="24"
              y="13.5"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="6.5"
              fontWeight="800"
              fontFamily="system-ui, sans-serif"
            >
              Danamon
            </text>
          </svg>
        </span>
      );

    case "GoPay":
      return (
        <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-lg border border-[#cbeff7] bg-[#ecfbff] px-1">
          <svg viewBox="0 0 48 24" className="h-5 w-10" aria-hidden="true">
            <rect width="48" height="24" rx="4" fill="#00AED6" />
            <circle cx="11" cy="12" r="5" fill="#FFFFFF" />
            <circle cx="11" cy="12" r="2.3" fill="#00AED6" />
            <text
              x="31"
              y="15"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="7.8"
              fontWeight="800"
              fontFamily="system-ui, sans-serif"
            >
              gopay
            </text>
          </svg>
        </span>
      );

    case "ShopeePay":
      return (
        <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-lg border border-[#fdd9d1] bg-[#fff2ef] px-1">
          <svg viewBox="0 0 48 24" className="h-5 w-10" aria-hidden="true">
            <rect width="48" height="24" rx="4" fill="#EE4D2D" />
            <path
              d="M9 9.5h8l-.8 8.5H9.8L9 9.5Zm2.2 0a1.8 1.8 0 0 1 3.6 0"
              fill="none"
              stroke="#FFFFFF"
              strokeWidth="1.5"
              strokeLinecap="round"
              strokeLinejoin="round"
            />
            <text
              x="32"
              y="14.8"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="6.3"
              fontWeight="800"
              fontFamily="system-ui, sans-serif"
            >
              SPay
            </text>
          </svg>
        </span>
      );

    case "OVO":
      return (
        <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-lg border border-[#dfd7f5] bg-[#f4f0ff] px-1">
          <svg viewBox="0 0 48 24" className="h-5 w-10" aria-hidden="true">
            <rect width="48" height="24" rx="4" fill="#4C3494" />
            <text
              x="24"
              y="15.5"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="10"
              fontWeight="900"
              fontFamily="system-ui, sans-serif"
            >
              OVO
            </text>
          </svg>
        </span>
      );

    case "DANA":
      return (
        <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-lg border border-[#cbe7fb] bg-[#ecf7ff] px-1">
          <svg viewBox="0 0 48 24" className="h-5 w-10" aria-hidden="true">
            <rect width="48" height="24" rx="4" fill="#118EEA" />
            <circle cx="10.5" cy="12" r="4" fill="#FFFFFF" />
            <path d="M8.5 12c1.2-1 2.8-1 4 0" stroke="#118EEA" strokeWidth="1.5" fill="none" strokeLinecap="round" />
            <text
              x="30.5"
              y="15"
              textAnchor="middle"
              fill="#FFFFFF"
              fontSize="8.2"
              fontWeight="800"
              fontFamily="system-ui, sans-serif"
            >
              DANA
            </text>
          </svg>
        </span>
      );

    default:
      return (
        <span className="flex h-9 w-12 shrink-0 items-center justify-center rounded-lg bg-[#fff0e5] text-xs font-extrabold text-[#f56600]">
          {id}
        </span>
      );
  }
}

export default function PaymentChannelDropdown({
  options,
  selectedId,
  onSelect,
  disabled = false,
}) {
  const [isOpen, setIsOpen] = useState(false);
  const containerRef = useRef(null);

  const dropdownOpen = isOpen && !disabled;

  const selectedOption =
    options.find((item) => item.id === selectedId) || options[0];

  useEffect(() => {
    function handleOutsideClick(event) {
      if (
        containerRef.current &&
        !containerRef.current.contains(event.target)
      ) {
        setIsOpen(false);
      }
    }

    function handleKeyDown(event) {
      if (event.key === "Escape") {
        setIsOpen(false);
      }
    }

    document.addEventListener("mousedown", handleOutsideClick);
    document.addEventListener("keydown", handleKeyDown);

    return () => {
      document.removeEventListener("mousedown", handleOutsideClick);
      document.removeEventListener("keydown", handleKeyDown);
    };
  }, []);

  function handleSelect(optionId) {
    onSelect(optionId);
    setIsOpen(false);
  }

  return (
    <div ref={containerRef} className="relative">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="listbox"
        aria-expanded={dropdownOpen}
        onClick={() => {
          if (!disabled) {
            setIsOpen((prev) => !prev);
          }
        }}
        className={`flex min-h-14 w-full items-center justify-between gap-3 rounded-2xl border bg-white px-4 py-3 text-left transition disabled:cursor-not-allowed disabled:opacity-65 ${
          dropdownOpen
            ? "border-[#ff6b00] ring-4 ring-[#ff6b00]/10"
            : "border-[#dfe4ea] hover:border-[#ffc49e]"
        }`}
      >
        <div className="flex min-w-0 items-center gap-3">
          <PaymentBrandLogo id={selectedOption.id} />

          <div className="min-w-0">
            <div className="flex flex-wrap items-center gap-2">
              <span className="font-extrabold text-[#172033]">
                {selectedOption.name}
              </span>

              <span className="rounded-full bg-[#f4f6f8] px-2.5 py-0.5 text-[11px] font-bold text-[#5f6b7a]">
                {selectedOption.categoryLabel}
              </span>
            </div>

            <p className="mt-0.5 truncate text-xs text-[#7b8593]">
              {selectedOption.subtitle}
            </p>
          </div>
        </div>

        <span
          className={`flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#fff5ed] text-[#f56600] transition-transform ${
            dropdownOpen ? "rotate-180" : ""
          }`}
        >
          <svg
            viewBox="0 0 24 24"
            className="h-4 w-4"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
            aria-hidden="true"
          >
            <path d="m6 9 6 6 6-6" />
          </svg>
        </span>
      </button>

      {dropdownOpen && (
        <ul
          role="listbox"
          aria-label="Daftar pilihan pembayaran"
          className="absolute left-0 right-0 z-20 mt-2 max-h-80 overflow-y-auto rounded-2xl border border-[#e1e6eb] bg-white p-2 shadow-[0_16px_40px_rgba(23,32,51,0.12)]"
        >
          {options.map((option) => {
            const isSelected = option.id === selectedOption.id;

            return (
              <li key={option.id} role="option" aria-selected={isSelected}>
                <button
                  type="button"
                  onClick={() => handleSelect(option.id)}
                  className={`flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                    isSelected
                      ? "bg-[#fff5ed]"
                      : "hover:bg-[#f7f9fb]"
                  }`}
                >
                  <div className="flex min-w-0 items-center gap-3">
                    <PaymentBrandLogo id={option.id} />

                    <div className="min-w-0">
                      <div className="flex flex-wrap items-center gap-2">
                        <span
                          className={`text-sm font-extrabold ${
                            isSelected ? "text-[#f56600]" : "text-[#172033]"
                          }`}
                        >
                          {option.name}
                        </span>

                        <span className="rounded-full bg-[#f4f6f8] px-2 py-0.5 text-[10px] font-bold text-[#697789]">
                          {option.categoryLabel}
                        </span>
                      </div>

                      <p className="mt-0.5 truncate text-xs text-[#7b8593]">
                        {option.subtitle}
                      </p>
                    </div>
                  </div>

                  <span
                    className={`flex h-5 w-5 shrink-0 items-center justify-center rounded-full border ${
                      isSelected
                        ? "border-[#ff6b00] bg-[#ff6b00] text-white"
                        : "border-[#cbd3dc] text-transparent"
                    }`}
                  >
                    <svg
                      viewBox="0 0 24 24"
                      className="h-3 w-3"
                      fill="none"
                      stroke="currentColor"
                      strokeWidth="3"
                      strokeLinecap="round"
                      strokeLinejoin="round"
                      aria-hidden="true"
                    >
                      <path d="m5 12 4 4L19 6" />
                    </svg>
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
