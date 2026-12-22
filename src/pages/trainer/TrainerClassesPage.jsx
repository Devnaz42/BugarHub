
import { useCallback, useEffect, useMemo, useState } from "react";
import { Navigate } from "react-router-dom";
import TrainerPageLayout from "../../components/TrainerPageLayout";
import { AdminIcon } from "../../components/AdminSidebar";
import { getStaffSession } from "../../utils/staffSession";
import {
  getTrainerPermissionRequests,
  requestTrainerPermission,
} from "../../utils/trainerPermissionRequests";
import { supabase } from "../../lib/supabaseClient";
import {
  fetchStaffClasses,
  fetchCurrentTrainerClassPermissions,
  createClassRecord,
  updateClassRecord,
  fetchClassReservationsForClass,
} from "../../utils/classSupabaseData";

const CLASS_TYPES = [
  { category: "Strength Training", description: "Latihan kekuatan, teknik gerakan, dan program beban." },
  { category: "Personal Training", description: "Sesi satu lawan satu dengan program individual." },
  { category: "HIIT", description: "Latihan interval intensitas tinggi." },
  { category: "Yoga", description: "Latihan mobilitas, pernapasan, keseimbangan, dan fokus." },
  { category: "Pilates", description: "Latihan kontrol tubuh, stabilitas inti, dan fleksibilitas." },
  { category: "Mobility & Flexibility", description: "Latihan mobilitas sendi dan fleksibilitas tubuh." },
  { category: "Spinning", description: "Latihan kardio menggunakan sepeda statis." },
  { category: "Zumba & Dance Fitness", description: "Latihan kebugaran berbasis gerakan tari." },
  { category: "CrossFit", description: "Latihan fungsional dengan kombinasi kekuatan dan kardio." },
  { category: "Boxing & Conditioning", description: "Teknik tinju, koordinasi, dan conditioning." },
  { category: "Body Balance", description: "Latihan kombinasi keseimbangan, peregangan, dan kontrol tubuh." },
  { category: "Functional Training", description: "Latihan gerakan fungsional untuk aktivitas sehari-hari." },
];

function formatDate(value) {
  if (!value) return "Tanggal belum tersedia";

  return new Date(`${value}T12:00:00`).toLocaleDateString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

function formatReservationDate(value) {
  if (!value) return "Tanggal belum tersedia";

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) return "Tanggal tidak valid";

  return date.toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function getClassStatus(item) {
  if (item.status === "draft") return "Draft";
  if (item.status === "cancelled") return "Dibatalkan";
  if (item.status === "completed") return "Selesai";

  if (Number(item.enrolledCount) >= Number(item.capacity)) {
    return "Penuh";
  }

  return "Dipublikasikan";
}

function memberInitials(name) {
  return String(name || "Member")
    .trim()
    .split(/\s+/)
    .filter(Boolean)
    .slice(0, 2)
    .map((part) => part.charAt(0))
    .join("")
    .toUpperCase() || "MB";
}

function ClassFormModal({
  types,
  item,
  onClose,
  onSave,
  classReservations = [],
  participantsLoading = false,
  isSaving = false,
}) {
  const isEdit = Boolean(item);

  const [title, setTitle] = useState(item?.title || "");
  const [category, setCategory] = useState(
    item?.category || types[0] || ""
  );
  const [date, setDate] = useState(item?.date || "");
  const [startTime, setStartTime] = useState(item?.startTime || "09:00");
  const [endTime, setEndTime] = useState(item?.endTime || "10:00");
  const [capacity, setCapacity] = useState(String(item?.capacity ?? 8));
  const [room, setRoom] = useState(item?.room || "Main Gym");
  const [description, setDescription] = useState(item?.description || "");
  const [error, setError] = useState("");
  const [memberSearch, setMemberSearch] = useState("");
  const [sortConfig, setSortConfig] = useState({
    key: "date",
    direction: "desc",
  });

  const participantRows = useMemo(() => {
    const query = memberSearch.trim().toLocaleLowerCase("id-ID");

    return (Array.isArray(classReservations) ? classReservations : [])
      .filter((reservation) => reservation.status === "joined")
      .filter((reservation) => {
        const name = String(reservation.memberName || "Member BugarHub")
          .toLocaleLowerCase("id-ID");
        const email = String(reservation.memberEmail || "")
          .toLocaleLowerCase("id-ID");

        return !query || name.includes(query) || email.includes(query);
      })
      .sort((left, right) => {
        const nameOrder = String(left.memberName || "Member").localeCompare(
          String(right.memberName || "Member"),
          "id",
          { sensitivity: "base" }
        );

        if (sortConfig.key === "name") {
          return sortConfig.direction === "asc" ? nameOrder : -nameOrder;
        }

        const leftDate = new Date(left.joinedAt || left.createdAt || 0).getTime();
        const rightDate = new Date(right.joinedAt || right.createdAt || 0).getTime();
        const dateOrder = leftDate - rightDate;

        return sortConfig.direction === "asc" ? dateOrder : -dateOrder;
      });
  }, [classReservations, memberSearch, sortConfig]);

  function toggleSort(key) {
    setSortConfig((current) => current.key === key
      ? {
        key,
        direction: current.direction === "asc" ? "desc" : "asc",
      }
      : {
        key,
        direction: key === "date" ? "desc" : "asc",
      });
  }

  function submit(event) {
    event.preventDefault();
    setError("");

    if (!title.trim() || !category || !date || !startTime || !endTime) {
      setError("Lengkapi seluruh informasi kelas.");
      return;
    }

    if (startTime >= endTime) {
      setError("Jam selesai harus lebih besar dari jam mulai.");
      return;
    }

    const numericCapacity = Number(capacity);

    if (!Number.isInteger(numericCapacity) || numericCapacity < 1 || numericCapacity > 100) {
      setError("Kapasitas harus antara 1 sampai 100 peserta.");
      return;
    }

    if (isEdit && numericCapacity < Number(item.enrolledCount || 0)) {
      setError(
        `Kapasitas tidak boleh lebih kecil dari ${item.enrolledCount} peserta yang sudah terdaftar.`
      );
      return;
    }

    onSave({
      title: title.trim(),
      category,
      date,
      startTime,
      endTime,
      capacity: numericCapacity,
      room,
      description: description.trim(),
    });
  }

  return (
    <div
      className="fixed inset-0 z-[70] flex items-center justify-center bg-[#182334]/45 p-4"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !isSaving) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="class-form-title"
        className="max-h-[92vh] w-full max-w-2xl overflow-y-auto rounded-2xl border border-[#e3e8ef] bg-white p-5 shadow-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#ff6b00]">
              Manajemen kelas
            </p>
            <h2
              id="class-form-title"
              className="mt-1 text-xl font-extrabold text-[#263346]"
            >
              {isEdit ? "Kelola kelas" : "Tambah jadwal kelas"}
            </h2>
            <p className="mt-1 text-sm text-[#7b899e]">
              Data kelas disimpan langsung ke database BugarHub.
            </p>
          </div>

          <button
            type="button"
            onClick={onClose}
            disabled={isSaving}
            aria-label="Tutup"
            className="h-9 w-9 shrink-0 rounded-full border border-[#e3e8ef] text-lg text-[#7b899e] hover:bg-slate-50 disabled:opacity-50"
          >
            ×
          </button>
        </div>

        <form onSubmit={submit} className="mt-5 space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <label className="block text-sm font-semibold text-[#344155]">
              Judul kelas
              <input
                value={title}
                onChange={(event) => setTitle(event.target.value)}
                maxLength={80}
                required
                placeholder="Contoh: Pilates Core"
                className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe5ed] px-3 text-sm outline-none focus:border-[#ff6b00]"
              />
            </label>

            <label className="block text-sm font-semibold text-[#344155]">
              Jenis latihan
              <select
                value={category}
                onChange={(event) => setCategory(event.target.value)}
                disabled={isEdit || types.length === 0}
                required
                className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe5ed] bg-white px-3 text-sm outline-none focus:border-[#ff6b00] disabled:bg-slate-100"
              >
                {types.map((type) => (
                  <option key={type} value={type}>{type}</option>
                ))}
              </select>
              {isEdit && (
                <span className="mt-1 block text-[11px] font-normal text-[#8a97aa]">
                  Jenis latihan tidak dapat diubah setelah kelas dibuat.
                </span>
              )}
            </label>

            <label className="block text-sm font-semibold text-[#344155]">
              Tanggal
              <input
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                required
                className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe5ed] px-3 text-sm outline-none focus:border-[#ff6b00]"
              />
            </label>

            <label className="block text-sm font-semibold text-[#344155]">
              Lokasi
              <select
                value={room}
                onChange={(event) => setRoom(event.target.value)}
                className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe5ed] bg-white px-3 text-sm outline-none focus:border-[#ff6b00]"
              >
                <option>Main Gym</option>
                <option>Studio A</option>
                <option>Studio B</option>
                <option>Training Area</option>
                <option>Studio C</option>
                <option>Outdoor Area</option>
              </select>
            </label>

            <label className="block text-sm font-semibold text-[#344155]">
              Jam mulai
              <input
                type="time"
                value={startTime}
                onChange={(event) => setStartTime(event.target.value)}
                required
                className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe5ed] px-3 text-sm outline-none focus:border-[#ff6b00]"
              />
            </label>

            <label className="block text-sm font-semibold text-[#344155]">
              Jam selesai
              <input
                type="time"
                value={endTime}
                onChange={(event) => setEndTime(event.target.value)}
                required
                className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe5ed] px-3 text-sm outline-none focus:border-[#ff6b00]"
              />
            </label>

            <label className="block text-sm font-semibold text-[#344155] sm:col-span-2">
              Kapasitas maksimal
              <input
                type="number"
                min="1"
                max="100"
                value={capacity}
                onChange={(event) => setCapacity(event.target.value)}
                required
                className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe5ed] px-3 text-sm outline-none focus:border-[#ff6b00]"
              />
              <span className="mt-1 block text-[11px] font-normal text-[#8a97aa]">
                Peserta terdaftar saat ini: {item?.enrolledCount ?? 0}. Jumlah peserta dikelola otomatis oleh database.
              </span>
            </label>
          </div>

          <label className="block text-sm font-semibold text-[#344155]">
            Deskripsi kelas
            <textarea
              rows={3}
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              maxLength={350}
              placeholder="Jelaskan fokus atau tujuan kelas..."
              className="mt-1.5 w-full rounded-lg border border-[#dfe5ed] px-3 py-2.5 text-sm outline-none focus:border-[#ff6b00]"
            />
          </label>

          {isEdit && (
            <section className="border-t border-[#edf0f4] pt-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <h3 className="text-base font-extrabold text-[#263346]">
                    Member kelas
                  </h3>
                  <p className="mt-1 text-xs leading-5 text-[#7b899e]">
                    Daftar member yang sudah bergabung melalui reservasi BugarHub.
                  </p>
                </div>
                <span className="rounded-full bg-[#f4f6f9] px-3 py-1.5 text-xs font-bold text-[#526177]">
                  {classReservations.length} member
                </span>
              </div>

              <div className="mt-3">
                <input
                  value={memberSearch}
                  onChange={(event) => setMemberSearch(event.target.value)}
                  onKeyDown={(event) => {
                    if (event.key === "Enter") event.preventDefault();
                  }}
                  placeholder="Cari nama atau email member..."
                  aria-label="Cari nama member kelas"
                  className="h-10 w-full rounded-lg border border-[#dfe5ed] px-3 text-sm outline-none transition focus:border-[#ff6b00]"
                />
              </div>

              <div className="mt-3 overflow-x-auto rounded-xl border border-[#e5e9ef]">
                <table className="w-full min-w-[480px] border-collapse text-left text-sm">
                  <thead className="bg-[#f8fafc] text-xs uppercase tracking-wide text-[#8794a8]">
                    <tr>
                      <th className="px-3 py-3 font-bold">
                        <button
                          type="button"
                          onClick={() => toggleSort("name")}
                          className="inline-flex items-center gap-1.5 transition hover:text-[#e85f00]"
                        >
                          Nama member
                          <span aria-hidden="true">
                            {sortConfig.key === "name"
                              ? (sortConfig.direction === "asc" ? "↑ A-Z" : "↓ Z-A")
                              : "↕"}
                          </span>
                        </button>
                      </th>
                      <th className="px-3 py-3 font-bold">
                        <button
                          type="button"
                          onClick={() => toggleSort("date")}
                          className="inline-flex items-center gap-1.5 transition hover:text-[#e85f00]"
                        >
                          Tanggal bergabung
                          <span aria-hidden="true">
                            {sortConfig.key === "date"
                              ? (sortConfig.direction === "desc" ? "↓ Baru-lama" : "↑ Lama-baru")
                              : "↕"}
                          </span>
                        </button>
                      </th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-[#edf0f4]">
                    {participantsLoading ? (
                      <tr>
                        <td colSpan={2} className="px-3 py-8 text-center text-sm text-[#8a97aa]">
                          Memuat daftar peserta...
                        </td>
                      </tr>
                    ) : participantRows.length === 0 ? (
                      <tr>
                        <td colSpan={2} className="px-3 py-8 text-center text-sm text-[#8a97aa]">
                          {memberSearch.trim()
                            ? "Member tidak ditemukan."
                            : "Belum ada member yang bergabung."}
                        </td>
                      </tr>
                    ) : participantRows.map((reservation) => (
                      <tr key={reservation.id} className="bg-white align-middle">
                        <td className="px-3 py-3">
                          <div className="flex items-center gap-3">
                            <span className="flex h-10 w-10 shrink-0 items-center justify-center rounded-full border border-[#ffe0ca] bg-[#fff1e7] text-xs font-extrabold text-[#df5b00]">
                              {memberInitials(reservation.memberName)}
                            </span>
                            <div className="min-w-0">
                              <p className="font-bold text-[#263346]">
                                {reservation.memberName}
                              </p>
                              {reservation.memberEmail && (
                                <p className="mt-0.5 truncate text-xs text-[#8a97aa]">
                                  {reservation.memberEmail}
                                </p>
                              )}
                            </div>
                          </div>
                        </td>
                        <td className="whitespace-nowrap px-3 py-3 text-xs text-[#526177]">
                          {formatReservationDate(reservation.joinedAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}

          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 border-t border-[#edf0f4] pt-4 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-[11px] text-[#8a97aa]">
              Status publikasi dan penghapusan kelas dikelola Admin.
            </span>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={isSaving}
                className="min-h-10 rounded-lg border border-[#dfe5ed] px-4 text-sm font-semibold text-[#526177] hover:bg-slate-50 disabled:opacity-50"
              >
                Batal
              </button>
              <button
                type="submit"
                disabled={isSaving || types.length === 0}
                className="min-h-10 rounded-lg bg-[#ff6b00] px-4 text-sm font-bold text-white transition hover:bg-[#ec6200] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {isSaving ? "Menyimpan..." : isEdit ? "Simpan perubahan" : "Simpan sebagai Draft"}
              </button>
            </div>
          </div>
        </form>
      </section>
    </div>
  );
}

function ClassCard({ item, onEdit }) {
  const full = Number(item.enrolledCount) >= Number(item.capacity);
  const status = getClassStatus(item);

  return (
    <article className="rounded-xl border border-[#e5e9ef] bg-white p-5 transition hover:border-[#d9e0e8] hover:shadow-sm">
      <div className="flex items-start justify-between gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#fff1e7] text-[#e85f00]">
          <AdminIcon name="dumbbell" className="h-5 w-5" />
        </span>
        <span className={`rounded-full px-2.5 py-1 text-[10px] font-bold ${
          item.status === "draft"
            ? "bg-amber-50 text-amber-700"
            : item.status === "cancelled"
              ? "bg-red-50 text-red-700"
              : item.status === "completed"
                ? "bg-slate-100 text-slate-600"
                : full
                  ? "bg-orange-50 text-orange-700"
                  : "bg-[#e8f7ef] text-emerald-700"
        }`}>
          {status}
        </span>
      </div>

      <h3 className="mt-4 text-base font-extrabold text-[#263346]">
        {item.title}
      </h3>
      <p className="mt-1 text-sm text-[#7b899e]">{item.category}</p>

      <div className="mt-4 grid grid-cols-2 gap-3 rounded-lg bg-[#f8fafc] p-3">
        <InfoItem label="Tanggal" value={formatDate(item.date)} />
        <InfoItem label="Waktu" value={`${item.startTime}–${item.endTime}`} />
        <InfoItem
          label="Peserta terdaftar"
          value={`${item.enrolledCount}/${item.capacity}`}
        />
        <InfoItem label="Lokasi" value={item.room} />
      </div>

      <p className="mt-3 min-h-10 text-xs leading-5 text-[#7b899e]">
        {item.description || "Belum ada deskripsi kelas."}
      </p>

      <button
        type="button"
        onClick={onEdit}
        className="mt-4 min-h-10 w-full rounded-lg border border-[#ffd4b3] px-3 text-sm font-bold text-[#e85f00] transition hover:bg-[#fff1e7]"
      >
        Kelola kelas
      </button>
    </article>
  );
}

function InfoItem({ label, value }) {
  return (
    <div>
      <p className="text-[10px] uppercase tracking-wide text-[#8a97aa]">
        {label}
      </p>
      <p className="mt-1 text-sm font-bold text-[#344155]">{value}</p>
    </div>
  );
}

function PermissionTypeCard({ type, request, onRequest }) {
  const pending = request?.status === "pending";
  const rejected = request?.status === "rejected";

  return (
    <article className="rounded-xl border border-[#e5e9ef] bg-white p-4 sm:p-5">
      <div className="flex items-start justify-between gap-3">
        <span className="flex h-11 w-11 items-center justify-center rounded-xl bg-[#f3f5f8] text-[#738198]">
          <AdminIcon name="activity" className="h-5 w-5" />
        </span>
        {pending ? (
          <span className="rounded-full bg-amber-50 px-2.5 py-1 text-[10px] font-bold text-amber-700">
            Menunggu persetujuan
          </span>
        ) : rejected ? (
          <span className="rounded-full bg-red-50 px-2.5 py-1 text-[10px] font-bold text-red-700">
            Permintaan ditolak
          </span>
        ) : (
          <span className="rounded-full bg-slate-100 px-2.5 py-1 text-[10px] font-bold text-slate-600">
            Belum memiliki izin
          </span>
        )}
      </div>

      <h3 className="mt-4 text-base font-extrabold text-[#263346]">
        {type.category}
      </h3>
      <p className="mt-2 min-h-10 text-xs leading-5 text-[#7b899e]">
        {type.description}
      </p>
      <button
        type="button"
        onClick={onRequest}
        disabled={pending}
        className={`mt-4 min-h-10 w-full rounded-lg border px-3 text-sm font-bold transition ${
          pending
            ? "cursor-not-allowed border-amber-100 bg-amber-50 text-amber-700"
            : "border-[#ffd4b3] text-[#e85f00] hover:bg-[#fff1e7]"
        }`}
      >
        {pending ? "Permintaan dikirim" : rejected ? "Minta izin lagi" : "Minta izin"}
      </button>
    </article>
  );
}

export default function TrainerClassesPage() {
  const [trainerSession] = useState(() => getStaffSession());

  const [trainerId, setTrainerId] = useState("");
  const [specialties, setSpecialties] = useState([]);
  const [classes, setClasses] = useState([]);
  const [classReservations, setClassReservations] = useState([]);
  const [participantsLoading, setParticipantsLoading] = useState(false);

  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [showCreateModal, setShowCreateModal] = useState(false);
  const [editingClass, setEditingClass] = useState(null);
  const [isSaving, setIsSaving] = useState(false);
  const [notice, setNotice] = useState("");
  const [permissionRequests, setPermissionRequests] = useState([]);

  const refreshPermissionRequests = useCallback(async () => {
    try {
      setPermissionRequests(await getTrainerPermissionRequests());
    } catch (error) {
      setNotice(error.message || "Gagal mengambil riwayat permintaan izin.");
    }
  }, []);

const refreshData = useCallback(async (silent = false) => {
  try {
    const [permissionData, classData] = await Promise.all([
      fetchCurrentTrainerClassPermissions(),
      fetchStaffClasses({ trainerOnly: true }),
    ]);

    setTrainerId(permissionData.trainerId);
    setSpecialties(permissionData.permittedClassTypes);
    setClasses(classData);
    setLoadError("");
  } catch (error) {
    setLoadError(error.message || "Gagal mengambil data kelas Trainer.");
  } finally {
    if (!silent) {
      setLoading(false);
    }
  }
}, []);

  const refreshParticipants = useCallback(async (classId) => {
    if (!classId) return;

    setParticipantsLoading(true);

    try {
      const rows = await fetchClassReservationsForClass(classId);
      setClassReservations(rows);
    } catch (error) {
      setClassReservations([]);
      setNotice(error.message || "Gagal mengambil daftar peserta kelas.");
    } finally {
      setParticipantsLoading(false);
    }
  }, []);

useEffect(() => {
  void Promise.resolve().then(() => refreshData());
  void refreshPermissionRequests();

  const handleFocus = () => {
    void refreshData(true);
    void refreshPermissionRequests();
  };

    window.addEventListener("focus", handleFocus);

    const channel = supabase
      .channel(`trainer-class-management-${crypto.randomUUID()}`)
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "classes" },
        () => {
          void refreshData(true);
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "class_reservations" },
        () => {
          void refreshData(true);
          if (editingClass?.id) {
            void refreshParticipants(editingClass.id);
          }
        }
      )
      .on(
        "postgres_changes",
        { event: "*", schema: "public", table: "trainer_admin_requests", filter: `trainer_id=eq.${trainerId}` },
        () => {
          void refreshPermissionRequests();
          void refreshData(true);
        }
      )
      .subscribe();

    return () => {
      window.removeEventListener("focus", handleFocus);
      void supabase.removeChannel(channel);
    };
  }, [refreshData, refreshParticipants, refreshPermissionRequests, editingClass?.id, trainerId]);

  const requestableTypes = useMemo(
    () => CLASS_TYPES.filter((item) => !specialties.includes(item.category)),
    [specialties]
  );

  const latestRequestsByCategory = useMemo(() => {
    const requests = new Map();

    permissionRequests
      .filter((item) => item.trainerId === trainerId)
      .sort((a, b) => new Date(b.requestedAt).getTime() - new Date(a.requestedAt).getTime())
      .forEach((item) => {
        if (!requests.has(item.category)) {
          requests.set(item.category, item);
        }
      });

    return requests;
  }, [permissionRequests, trainerId]);

  function closeModal() {
    if (isSaving) return;

    setShowCreateModal(false);
    setEditingClass(null);
    setClassReservations([]);
    setNotice("");
  }

  async function openEditModal(item) {
    setEditingClass(item);
    setShowCreateModal(false);
    setClassReservations([]);
    setNotice("");

    await refreshParticipants(item.id);
  }

  async function saveClass(input) {
    setIsSaving(true);
    setNotice("");

    try {
      if (editingClass) {
        const updated = await updateClassRecord(editingClass.id, input);

        setClasses((current) =>
          current.map((item) => item.id === updated.id ? updated : item)
        );

        setNotice("Perubahan kelas berhasil disimpan.");
      } else {
        const created = await createClassRecord({
          ...input,
          trainerId,
        });

        setClasses((current) =>
          [...current, created].sort((a, b) =>
            `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`)
          )
        );

        setNotice(
          "Jadwal berhasil dibuat sebagai Draft. Admin perlu memublikasikan kelas sebelum dapat dilihat Member."
        );
      }

      setEditingClass(null);
      setShowCreateModal(false);
      setClassReservations([]);
    } catch (error) {
      setNotice(error.message || "Gagal menyimpan jadwal kelas.");
    } finally {
      setIsSaving(false);
    }
  }

  async function handlePermissionRequest(category) {
    const trainer = {
      ...trainerSession,
      id: trainerId,
      role: "trainer",
    };

    try {
      const result = await requestTrainerPermission(trainer, category);
      await refreshPermissionRequests();
      if (result.ok) setNotice(`Permintaan izin ${category} berhasil dikirim ke Admin.`);
      else if (result.reason === "already_pending") setNotice(`Permintaan izin ${category} sudah menunggu persetujuan Admin.`);
      else setNotice(`Akunmu sudah memiliki izin ${category}.`);
    } catch (error) {
      setNotice(error.message || "Permintaan izin gagal dikirim.");
    }
  }

  if (!trainerSession || trainerSession.role !== "trainer") {
    return <Navigate to="/admin/login" replace />;
  }

  const actions = (
    <button
      type="button"
      onClick={() => {
        setEditingClass(null);
        setClassReservations([]);
        setShowCreateModal(true);
        setNotice("");
      }}
      disabled={specialties.length === 0}
      className="inline-flex min-h-10 items-center gap-2 rounded-lg bg-[#ff6b00] px-4 text-sm font-bold text-white transition hover:bg-[#eb6200] disabled:cursor-not-allowed disabled:opacity-50"
    >
      <AdminIcon name="activity" className="h-4 w-4" />
      Tambah jadwal kelas
    </button>
  );

  return (
    <TrainerPageLayout
      title="Manajemen Kelas"
      subtitle="Kelola jadwal kelas sesuai izin spesialisasi Trainer yang tercatat di database."
      actions={actions}
    >
      {notice && (
        <div
          role="status"
          className="mb-4 flex items-center justify-between gap-3 rounded-xl border border-[#cfeedd] bg-[#f0fbf5] px-4 py-3 text-sm text-[#176b43]"
        >
          <span>{notice}</span>
          <button
            type="button"
            onClick={() => setNotice("")}
            aria-label="Tutup"
            className="font-bold"
          >
            ×
          </button>
        </div>
      )}

      {loadError && (
        <div
          role="alert"
          className="mb-4 flex flex-wrap items-center justify-between gap-3 rounded-xl border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700"
        >
          <span>{loadError}</span>
          <button
            type="button"
            onClick={() => {
            setLoading(true);
            setLoadError("");
            void refreshData();
          }}
            className="font-bold underline"
          >
            Coba lagi
          </button>
        </div>
      )}

      <section className="rounded-xl border border-[#e5e9ef] bg-white p-4 sm:p-5">
        <div className="flex items-start gap-3">
          <span className="flex h-11 w-11 shrink-0 items-center justify-center rounded-xl bg-[#fff1e7] text-[#e85f00]">
            <AdminIcon name="shield" className="h-5 w-5" />
          </span>
          <div className="min-w-0">
            <h2 className="font-extrabold text-[#263346]">
              Spesialisasi dan izin kelas
            </h2>
            <p className="mt-1 text-sm leading-6 text-[#7b899e]">
              Izin kelas diambil dari profil Trainer.
            </p>
            <div className="mt-3 flex flex-wrap gap-2">
              {specialties.map((item) => (
                <span
                  key={item}
                  className="rounded-full border border-[#f5d4bd] bg-[#fff7f1] px-3 py-1.5 text-xs font-semibold text-[#9a4f1b]"
                >
                  {item}
                </span>
              ))}
              {!loading && specialties.length === 0 && (
                <span className="text-sm text-[#8a97aa]">
                  Belum ada izin kategori kelas. Hubungi Admin.
                </span>
              )}
            </div>
          </div>
        </div>
      </section>

      <section className="mt-6">
        <div className="mb-3 flex items-end justify-between gap-3">
          <div>
            <h2 className="text-lg font-extrabold text-[#263346]">
              Kelas yang dapat dikelola
            </h2>
            <p className="mt-1 text-sm text-[#7b899e]">
              Jadwal dan kapasitas kelas diambil langsung dari data yang tersimpan.
            </p>
          </div>
          <span className="rounded-full bg-[#e8f7ef] px-3 py-1.5 text-xs font-bold text-emerald-700">
            {classes.length} kelas
          </span>
        </div>

        {loading ? (
          <div className="rounded-xl border border-dashed border-[#dfe5ed] bg-white px-5 py-10 text-center text-sm text-[#8a97aa]">
            Memuat jadwal kelas...
          </div>
        ) : classes.length === 0 ? (
          <div className="rounded-xl border border-dashed border-[#dfe5ed] bg-white px-5 py-10 text-center text-sm text-[#8a97aa]">
            Belum ada jadwal kelas. Gunakan tombol Tambah jadwal kelas untuk membuat jadwal baru.
          </div>
        ) : (
          <div className="grid gap-4 xl:grid-cols-2">
            {classes.map((item) => (
              <ClassCard
                key={item.id}
                item={item}
                onEdit={() => void openEditModal(item)}
              />
            ))}
          </div>
        )}
      </section>

      <section className="mt-7">
        <div className="mb-3 flex flex-col gap-1 sm:flex-row sm:items-end sm:justify-between">
          <div>
            <h2 className="text-lg font-extrabold text-[#263346]">
              Izin Kelas Lainnya
            </h2>
            <p className="mt-1 text-sm text-[#7b899e]">
              Ajukan izin kepada Admin untuk mengelola jenis latihan lainnya.
            </p>
          </div>
          <span className="self-start rounded-full bg-slate-100 px-3 py-1.5 text-xs font-bold text-slate-600 sm:self-auto">
            {requestableTypes.length} jenis latihan
          </span>
        </div>

        <div className="grid gap-4 xl:grid-cols-2">
          {requestableTypes.map((type) => (
            <PermissionTypeCard
              key={type.category}
              type={type}
              request={latestRequestsByCategory.get(type.category)}
              onRequest={() => handlePermissionRequest(type.category)}
            />
          ))}

          {requestableTypes.length === 0 && (
            <div className="rounded-xl border border-dashed border-[#dfe5ed] bg-white px-5 py-8 text-center text-sm text-[#8a97aa]">
              Kamu telah memiliki izin untuk seluruh jenis latihan yang tersedia.
            </div>
          )}
        </div>
      </section>

      {(showCreateModal || editingClass) && (
        <ClassFormModal
          types={editingClass ? [editingClass.category] : specialties}
          item={editingClass}
          classReservations={classReservations}
          participantsLoading={participantsLoading}
          isSaving={isSaving}
          onClose={closeModal}
          onSave={saveClass}
        />
      )}
    </TrainerPageLayout>
  );
}
