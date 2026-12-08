import { useEffect, useState } from "react";
import { supabase } from "../../lib/supabaseClient";
import AdminSidebar, { AdminIcon } from "../../components/AdminSidebar";

function formatDate(value) {
  if (!value) return "-";
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "full",
  }).format(new Date(`${value}T00:00:00`));
}

function formatTime(value) {
  return String(value || "").slice(0, 5);
}

function formatRequestedAt(value) {
  if (!value) return "Waktu tidak tersedia";
  return new Intl.DateTimeFormat("id-ID", {
    dateStyle: "medium",
    timeStyle: "short",
  }).format(new Date(value));
}

async function fetchCancellationRequests() {
  // Ambil booking tanpa embedded relation agar tidak bergantung pada
  // relasi PostgREST yang berbeda untuk member_id dan trainer_id.
  const { data: bookingRows, error: bookingError } = await supabase
    .from("pt_bookings")
    .select(`
      id,
      member_id,
      trainer_id,
      booking_date,
      start_time,
      end_time,
      activity,
      location,
      status,
      cancellation_reason,
      pt_credit_charged,
      refund_processed,
      created_at
    `)
    .eq("status", "cancellation_requested")
    .order("created_at", { ascending: false });

  if (bookingError) throw bookingError;

  const rows = bookingRows || [];
  if (rows.length === 0) return [];

  // Ambil nama Member dan Trainer secara terpisah.
  // Admin boleh membaca nama dari profiles melalui policy Admin.
  const profileIds = [
    ...new Set(
      rows.flatMap((row) => [row.member_id, row.trainer_id]).filter(Boolean)
    ),
  ];

  const { data: profileRows, error: profileError } = await supabase
    .from("profiles")
    .select("id, full_name")
    .in("id", profileIds);

  if (profileError) throw profileError;

  const namesById = new Map(
    (profileRows || []).map((profile) => [profile.id, profile.full_name])
  );

  return rows.map((row) => ({
    ...row,
    member: {
      full_name: namesById.get(row.member_id) || "Member",
    },
    trainer: {
      full_name: namesById.get(row.trainer_id) || "Trainer",
    },
  }));
}

function RequestCard({ request, onDecision, saving }) {
  return (
    <article className="rounded-2xl border border-[#e5e9ef] bg-white p-5 shadow-[0_2px_7px_rgba(27,39,58,0.02)]">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <div className="flex flex-wrap items-center gap-2">
            <span className="rounded-full bg-[#fff1e7] px-3 py-1 text-[11px] font-bold text-[#c85b12]">
              Menunggu persetujuan
            </span>
            <span className="text-[11px] text-[#98a2b3]">
              Diajukan {formatRequestedAt(request.created_at)}
            </span>
          </div>
          <h2 className="mt-3 text-lg font-extrabold text-[#263346]">
            {request.member?.full_name || "Member"}
          </h2>
          <p className="mt-1 text-sm text-[#7b899e]">
            Trainer: {request.trainer?.full_name || "Trainer"}
          </p>
        </div>
        <span className="rounded-lg bg-[#f5f7fa] px-3 py-2 text-xs font-semibold text-[#64748b]">
          ID: {request.id.slice(0, 8)}…
        </span>
      </div>

      <div className="mt-5 grid grid-cols-1 gap-3 sm:grid-cols-3">
        <div className="rounded-xl bg-[#f8fafc] p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#94a0b1]">
            Tanggal
          </p>
          <p className="mt-1 text-sm font-bold text-[#344155]">
            {formatDate(request.booking_date)}
          </p>
        </div>
        <div className="rounded-xl bg-[#f8fafc] p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#94a0b1]">
            Waktu
          </p>
          <p className="mt-1 text-sm font-bold text-[#344155]">
            {formatTime(request.start_time)}–{formatTime(request.end_time)}
          </p>
        </div>
        <div className="rounded-xl bg-[#f8fafc] p-3">
          <p className="text-[11px] font-semibold uppercase tracking-wide text-[#94a0b1]">
            Aktivitas
          </p>
          <p className="mt-1 text-sm font-bold text-[#344155]">
            {request.activity || "Personal Training"}
          </p>
        </div>
      </div>

      <div className="mt-4 rounded-xl border border-[#f3e2d6] bg-[#fffaf6] p-4">
        <p className="text-xs font-bold uppercase tracking-wide text-[#9a5b32]">
          Alasan pembatalan
        </p>
        <p className="mt-2 whitespace-pre-wrap text-sm leading-6 text-[#5b6472]">
          {request.cancellation_reason || "Tidak ada alasan yang dicantumkan."}
        </p>
      </div>

      <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
        <p className="text-xs text-[#7b899e]">
          {request.pt_credit_charged && !request.refund_processed
            ? "Jika disetujui, 1 PT Credit akan dikembalikan."
            : request.refund_processed
              ? "Refund untuk booking ini sudah diproses."
              : "Tidak ada PT Credit yang perlu dikembalikan."}
        </p>
        <div className="flex flex-wrap gap-2">
          <button
            type="button"
            disabled={saving}
            onClick={() => onDecision(request, false)}
            className="min-h-10 rounded-xl border border-red-200 bg-white px-4 text-sm font-bold text-red-600 transition hover:bg-red-50 disabled:cursor-not-allowed disabled:opacity-50"
          >
            Tolak
          </button>
          <button
            type="button"
            disabled={saving}
            onClick={() => onDecision(request, true)}
            className="min-h-10 rounded-xl bg-[#ff6b00] px-4 text-sm font-bold text-white transition hover:bg-[#e85f00] disabled:cursor-not-allowed disabled:opacity-50"
          >
            Setujui pembatalan
          </button>
        </div>
      </div>
    </article>
  );
}

function AdminPTCancellationsPage() {
  const [requests, setRequests] = useState([]);
  const [isLoading, setIsLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [notice, setNotice] = useState("");
  const [selectedRequest, setSelectedRequest] = useState(null);
  const [decision, setDecision] = useState(null);
  const [adminNote, setAdminNote] = useState("");
  const [isSaving, setIsSaving] = useState(false);
  const [actionError, setActionError] = useState("");

  async function loadRequests() {
    const rows = await fetchCancellationRequests();
    setRequests(rows);
    setLoadError("");
  }

  useEffect(() => {
    let isMounted = true;

    const loadInitialRequests = async () => {
      try {
        const rows = await fetchCancellationRequests();

        if (!isMounted) return;

        setRequests(rows);
        setLoadError("");
      } catch (error) {
        if (!isMounted) return;

        setLoadError(
          error.message || "Gagal mengambil permintaan pembatalan."
        );
      } finally {
        if (isMounted) setIsLoading(false);
      }
    };

    void loadInitialRequests();

    const handleFocus = () => {
      void loadInitialRequests();
    };

    window.addEventListener("focus", handleFocus);

    return () => {
      isMounted = false;
      window.removeEventListener("focus", handleFocus);
    };
  }, []);

  function openDecision(request, approve) {
    setSelectedRequest(request);
    setDecision(approve);
    setAdminNote("");
    setActionError("");
  }

  async function submitDecision(event) {
    event.preventDefault();
    if (!selectedRequest || decision === null) return;

    if (!decision && adminNote.trim().length < 3) {
      setActionError("Catatan penolakan minimal 3 karakter.");
      return;
    }

    setIsSaving(true);
    setActionError("");

    try {
      const note = adminNote.trim() || null;
      const { error } = await supabase.rpc("admin_resolve_pt_cancellation", {
        p_booking_id: selectedRequest.id,
        p_approve: decision,
        // Saat menolak, wajib simpan alasan Admin. Saat menyetujui,
        // null akan mempertahankan alasan pembatalan dari pengaju.
        p_admin_note: note,
      });

      if (error) throw error;

      setNotice(
        decision
          ? `Pembatalan booking ${selectedRequest.id.slice(0, 8)} disetujui. Refund diproses oleh database jika memenuhi syarat.`
          : `Pembatalan booking ${selectedRequest.id.slice(0, 8)} ditolak. Booking dikembalikan ke status sebelumnya.`
      );
      setSelectedRequest(null);
      setDecision(null);
      setAdminNote("");
      await loadRequests();
    } catch (error) {
      setActionError(error.message || "Keputusan Admin gagal diproses.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handleRefresh() {
    setIsLoading(true);
    setNotice("");
    try {
      await loadRequests();
    } catch (error) {
      setLoadError(error.message || "Gagal memperbarui permintaan.");
    } finally {
      setIsLoading(false);
    }
  }

  return (
    <main className="min-h-screen bg-[#f8fafc] text-[#263346] md:flex">
      <AdminSidebar />

      <div className="min-w-0 flex-1">
        <header className="flex h-[70px] items-center border-b border-[#e5e9ef] bg-white px-5 sm:px-8 lg:px-10">
          <div className="flex items-center gap-3 text-sm">
            <span className="text-[#8a97aa]">Workspace</span>
            <AdminIcon name="chevron" className="h-4 w-4 text-[#9aa5b4]" />
            <span className="font-semibold text-[#263346]">Pembatalan PT</span>
          </div>
        </header>

        <div className="mx-auto max-w-[1400px] px-5 pb-10 pt-7 sm:px-8 lg:px-10 lg:pt-8">
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-end sm:justify-between">
            <div>
              <p className="mb-1 text-xs font-bold uppercase tracking-[0.12em] text-[#ff6b00]">
                Admin workspace
              </p>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#263346] sm:text-[30px]">
                Permintaan Pembatalan PT
              </h1>
              <p className="mt-2 max-w-2xl text-sm leading-6 text-[#7b899e]">
                Tinjau permintaan pembatalan sesi Personal Trainer. Persetujuan akan
                memperbarui status booking dan mengembalikan PT Credit jika memenuhi syarat.
              </p>
            </div>
            <button
              type="button"
              onClick={handleRefresh}
              disabled={isLoading}
              className="inline-flex min-h-10 items-center justify-center gap-2 self-start rounded-xl border border-[#e5e9ef] bg-white px-4 text-sm font-semibold text-[#59677c] transition hover:border-[#ffd4b3] hover:text-[#e85f00] disabled:opacity-50 sm:self-auto"
            >
              <AdminIcon name="activity" className="h-4 w-4" />
              {isLoading ? "Memuat..." : "Perbarui"}
            </button>
          </div>

          {notice && (
            <div role="status" className="mb-5 rounded-xl border border-emerald-200 bg-emerald-50 px-4 py-3 text-sm text-emerald-800">
              {notice}
            </div>
          )}
          {loadError && (
            <div role="alert" className="mb-5 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              {loadError}
            </div>
          )}

          <section className="mb-5 grid grid-cols-1 gap-4 sm:grid-cols-3">
            <article className="rounded-xl border border-[#e5e9ef] bg-white p-5">
              <p className="text-sm font-medium text-[#7b899e]">Menunggu keputusan</p>
              <p className="mt-3 text-3xl font-extrabold text-[#263346]">{requests.length}</p>
              <p className="mt-2 text-xs text-[#94a0b1]">Permintaan pembatalan yang masih terbuka</p>
            </article>
            <article className="rounded-xl border border-[#e5e9ef] bg-white p-5">
              <p className="text-sm font-medium text-[#7b899e]">Potensi refund PT Credit</p>
              <p className="mt-3 text-3xl font-extrabold text-[#e85f00]">
                {requests.filter((item) => item.pt_credit_charged && !item.refund_processed).length}
              </p>
              <p className="mt-2 text-xs text-[#94a0b1]">Akan dikembalikan jika disetujui</p>
            </article>
            <article className="rounded-xl border border-[#e5e9ef] bg-white p-5">
              <p className="text-sm font-medium text-[#7b899e]">Sumber data</p>
              <p className="mt-3 text-xl font-extrabold text-[#263346]">Supabase</p>
              <p className="mt-2 text-xs text-[#94a0b1]">Status dan keputusan diproses oleh database</p>
            </article>
          </section>

          <section className="space-y-4">
            <div className="flex items-center justify-between gap-3">
              <h2 className="text-base font-extrabold text-[#263346]">Daftar permintaan</h2>
              <span className="rounded-full bg-[#fff1e7] px-3 py-1 text-xs font-bold text-[#c85b12]">
                {requests.length} menunggu
              </span>
            </div>

            {isLoading ? (
              <div className="rounded-2xl border border-dashed border-[#dfe5ed] bg-white px-5 py-12 text-center text-sm text-[#7b899e]">
                Memuat permintaan pembatalan...
              </div>
            ) : requests.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-[#dfe5ed] bg-white px-5 py-12 text-center">
                <span className="mx-auto flex h-12 w-12 items-center justify-center rounded-2xl bg-[#f4f6f9] text-[#8a97aa]">
                  <AdminIcon name="check" className="h-6 w-6" />
                </span>
                <h3 className="mt-4 text-sm font-bold text-[#344155]">
                  Tidak ada permintaan pembatalan
                </h3>
                <p className="mt-1 text-xs text-[#8a97aa]">
                  Permintaan baru dari Member atau Trainer akan muncul di sini.
                </p>
              </div>
            ) : (
              requests.map((request) => (
                <RequestCard
                  key={request.id}
                  request={request}
                  onDecision={openDecision}
                  saving={isSaving}
                />
              ))
            )}
          </section>
        </div>
      </div>

      {selectedRequest && decision !== null && (
        <div className="fixed inset-0 z-[120] flex items-center justify-center bg-[#182235]/45 p-4">
          <section
            role="dialog"
            aria-modal="true"
            aria-labelledby="decision-title"
            className="w-full max-w-lg rounded-2xl bg-white p-5 shadow-2xl sm:p-6"
          >
            <div className="flex items-start justify-between gap-4">
              <div>
                <p className="text-xs font-bold uppercase tracking-wide text-[#ff6b00]">
                  Konfirmasi Admin
                </p>
                <h2 id="decision-title" className="mt-1 text-xl font-extrabold text-[#263346]">
                  {decision ? "Setujui pembatalan?" : "Tolak pembatalan?"}
                </h2>
              </div>
              <button
                type="button"
                onClick={() => { setSelectedRequest(null); setDecision(null); setActionError(""); }}
                disabled={isSaving}
                aria-label="Tutup dialog"
                className="rounded-lg p-2 text-[#8a97aa] hover:bg-[#f4f6f9]"
              >
                <span aria-hidden="true">✕</span>
              </button>
            </div>

            <p className="mt-3 text-sm leading-6 text-[#69778c]">
              {decision
                ? "Booking akan dibatalkan. Jika PT Credit sebelumnya dipotong dan belum dikembalikan, database akan memproses refund satu kali."
                : "Booking akan dikembalikan ke status sebelumnya. Tidak ada PT Credit yang dikembalikan."}
            </p>

            <div className="mt-4 rounded-xl bg-[#f8fafc] p-3 text-sm">
              <p className="font-bold text-[#344155]">{selectedRequest.member?.full_name || "Member"}</p>
              <p className="mt-1 text-xs text-[#7b899e]">
                {formatDate(selectedRequest.booking_date)} · {formatTime(selectedRequest.start_time)}–{formatTime(selectedRequest.end_time)}
              </p>
            </div>

            <form onSubmit={submitDecision} className="mt-4">
              <label htmlFor="admin-note" className="mb-2 block text-sm font-semibold text-[#344155]">
                Catatan Admin {decision ? "(opsional)" : "(wajib saat menolak)"}
              </label>
              <textarea
                id="admin-note"
                value={adminNote}
                onChange={(event) => setAdminNote(event.target.value)}
                rows={3}
                placeholder={decision ? "Tambahkan catatan jika diperlukan..." : "Tuliskan alasan penolakan..."}
                className="w-full resize-y rounded-xl border border-[#dfe5ed] px-3 py-2.5 text-sm text-[#344155] outline-none transition focus:border-[#ff9a57] focus:ring-2 focus:ring-[#ff6b00]/10"
              />
              {actionError && (
                <p role="alert" className="mt-2 text-xs text-red-600">{actionError}</p>
              )}
              <div className="mt-5 flex flex-wrap justify-end gap-2">
                <button
                  type="button"
                  disabled={isSaving}
                  onClick={() => { setSelectedRequest(null); setDecision(null); setActionError(""); }}
                  className="min-h-10 rounded-xl border border-[#e5e9ef] px-4 text-sm font-semibold text-[#64748b] hover:bg-[#f8fafc] disabled:opacity-50"
                >
                  Kembali
                </button>
                <button
                  type="submit"
                  disabled={isSaving || (!decision && adminNote.trim().length < 3)}
                  className={`min-h-10 rounded-xl px-4 text-sm font-bold text-white disabled:cursor-not-allowed disabled:opacity-50 ${decision ? "bg-[#ff6b00] hover:bg-[#e85f00]" : "bg-red-600 hover:bg-red-700"}`}
                >
                  {isSaving ? "Memproses..." : decision ? "Ya, setujui" : "Ya, tolak"}
                </button>
              </div>
            </form>
          </section>
        </div>
      )}
    </main>
  );
}

export default AdminPTCancellationsPage;
