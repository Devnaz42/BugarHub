import { useEffect } from "react";

export default function ConfirmModal({
  open,
  title = "Konfirmasi",
  description = "",
  confirmLabel = "Ya, Lanjutkan",
  cancelLabel = "Kembali",
  tone = "danger",
  isLoading = false,
  onConfirm,
  onCancel,
}) {
  useEffect(() => {
    if (!open) return undefined;

    function handleKeyDown(event) {
      if (event.key === "Escape" && !isLoading) {
        onCancel?.();
      }
    }

    document.addEventListener("keydown", handleKeyDown);
    return () => document.removeEventListener("keydown", handleKeyDown);
  }, [open, isLoading, onCancel]);

  if (!open) return null;

  const isDanger = tone === "danger";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-900/45 p-4 backdrop-blur-[2px]"
      role="dialog"
      aria-modal="true"
      aria-labelledby="confirm-modal-title"
      onClick={() => {
        if (!isLoading) onCancel?.();
      }}
    >
      <div
        className="max-h-[90dvh] w-full max-w-[420px] overflow-y-auto rounded-2xl border border-[#e5e9ef] bg-white p-6 shadow-2xl"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="flex items-start gap-3.5">
          <span
            className={`flex h-11 w-11 shrink-0 items-center justify-center rounded-xl ${
              isDanger
                ? "bg-red-50 text-red-600"
                : "bg-[#fff0e5] text-[#f56600]"
            }`}
            aria-hidden="true"
          >
            <svg
              viewBox="0 0 24 24"
              className="h-5 w-5"
              fill="none"
              stroke="currentColor"
              strokeWidth="2.2"
              strokeLinecap="round"
              strokeLinejoin="round"
            >
              <circle cx="12" cy="12" r="9" />
              <path d="M12 8v5" />
              <circle cx="12" cy="16.5" r="0.6" fill="currentColor" />
            </svg>
          </span>

          <div className="min-w-0 flex-1">
            <h2
              id="confirm-modal-title"
              className="text-base font-extrabold text-[#172033]"
            >
              {title}
            </h2>
            {description && (
              <p className="mt-1.5 text-sm leading-6 text-[#64748b]">
                {description}
              </p>
            )}
          </div>
        </div>

        <div className="mt-6 flex flex-col-reverse gap-2.5 sm:flex-row sm:justify-end">
          <button
            type="button"
            disabled={isLoading}
            onClick={onCancel}
            className="min-h-10 rounded-full border border-[#dfe4ea] bg-white px-5 py-2 text-sm font-bold text-[#475569] transition hover:bg-[#f8fafc] disabled:cursor-not-allowed disabled:opacity-60"
          >
            {cancelLabel}
          </button>

          <button
            type="button"
            disabled={isLoading}
            onClick={onConfirm}
            className={`min-h-10 rounded-full px-5 py-2 text-sm font-extrabold text-white transition disabled:cursor-not-allowed disabled:opacity-60 ${
              isDanger
                ? "bg-red-600 hover:bg-red-700"
                : "bg-[#ff6b00] hover:bg-[#ed6100]"
            }`}
          >
            {isLoading ? "Memproses..." : confirmLabel}
          </button>
        </div>
      </div>
    </div>
  );
}
