import { useCallback, useEffect, useMemo, useState } from "react";
import AdminSidebar, { AdminIcon } from "../../components/AdminSidebar";
import { supabase } from "../../lib/supabaseClient";
import {
  createClassRecord,
  fetchAdminPTSchedule,
  fetchActiveClassTrainers,
  fetchClassReservationsForClass,
  fetchStaffClasses,
  setAdminClassStatus,
  updateClassRecord,
} from "../../utils/classSupabaseData";

const DAY_NAMES = ["Senin", "Selasa", "Rabu", "Kamis", "Jumat", "Sabtu", "Minggu"];
const TIME_SLOTS = ["07:00", "10:00", "13:00", "16:00", "19:00"];

function toISODate(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, "0");
  const day = String(date.getDate()).padStart(2, "0");
  return `${year}-${month}-${day}`;
}

function fromISODate(value) {
  if (!value) return new Date();
  const [year, month, day] = value.split("-").map(Number);
  return new Date(year, month - 1, day);
}

function addDays(date, amount) {
  const copy = new Date(date);
  copy.setDate(copy.getDate() + amount);
  return copy;
}

function getMonday(date) {
  const copy = new Date(date);
  copy.setHours(0, 0, 0, 0);
  const day = (copy.getDay() + 6) % 7;
  copy.setDate(copy.getDate() - day);
  return copy;
}

function dateRangeLabel(start) {
  const end = addDays(start, 6);
  const sameMonth = start.getMonth() === end.getMonth();
  const startText = start.toLocaleDateString("id-ID", {
    day: "numeric",
    month: sameMonth ? undefined : "long",
  });
  const endText = end.toLocaleDateString("id-ID", {
    day: "numeric",
    month: "long",
    year: "numeric",
  });
  return `${startText} – ${endText}`;
}

function closestTimeSlot(startTime) {
  const [hours, minutes] = String(startTime || "07:00").split(":").map(Number);
  const targetMinutes = (hours || 0) * 60 + (minutes || 0);

  return TIME_SLOTS.reduce((closest, slot) => {
    const [slotHours, slotMinutes] = slot.split(":").map(Number);
    const [closestHours, closestMinutes] = closest.split(":").map(Number);
    const slotDistance = Math.abs(targetMinutes - (slotHours * 60 + slotMinutes));
    const closestDistance = Math.abs(targetMinutes - (closestHours * 60 + closestMinutes));
    return slotDistance < closestDistance ? slot : closest;
  }, TIME_SLOTS[0]);
}

function toCalendarClass(item) {
  return {
    ...item,
    date: item.date || item.dateISO,
    slot: closestTimeSlot(item.startTime),
    time: `${item.startTime || "—"}–${item.endTime || "—"}`,
    studio: item.room || "Gym BugarHub",
    trainer: item.trainerName || "PT/Coach",
    joined: Number(item.students ?? item.enrolledCount ?? 0),
    capacity: Number(item.capacity || 0),
  };
}

function toCalendarPTBooking(item) {
  return {
    ...item,
    slot: closestTimeSlot(item.startTime),
    time: `${item.startTime || "—"}–${item.endTime || "—"}`,
    studio: item.room || "Gym BugarHub",
    trainer: item.trainerName || "Trainer",
    joined: 1,
    capacity: 1,
  };
}

function getStatusLabel(item) {
  if (item.status === "cancellation_requested") return "Menunggu pembatalan";
  if (item.status === "requested") return "Menunggu konfirmasi";
  if (item.status === "declined") return "Ditolak";
  if (item.status === "draft") return "Draft";
  if (item.status === "cancelled") return "Dibatalkan";
  if (item.status === "completed") return "Selesai";
  if (item.status === "published" && item.capacity > 0 && item.joined >= item.capacity) {
    return "Penuh";
  }
  return "Terjadwal";
}

function getStatusStyle(item) {
  const label = getStatusLabel(item);
  if (label === "Menunggu pembatalan" || label === "Menunggu konfirmasi") return "border-amber-200 bg-amber-50 text-amber-700";
  if (label === "Ditolak") return "border-slate-200 bg-slate-100 text-slate-600";
  if (label === "Draft") return "border-violet-200 bg-violet-50 text-violet-700";
  if (label === "Dibatalkan") return "border-red-200 bg-red-50 text-red-700";
  if (label === "Selesai") return "border-slate-200 bg-slate-100 text-slate-600";
  if (label === "Penuh") return "border-[#ffd4b3] bg-[#fff0e5] text-[#d85c00]";
  return "border-emerald-200 bg-[#e7f7ef] text-emerald-700";
}

function formatDateTime(value) {
  if (!value) return "—";
  return new Date(value).toLocaleString("id-ID", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function ClassModal({
  item,
  trainers,
  defaultDate,
  reservations,
  rosterLoading,
  saving,
  onClose,
  onSave,
  onChangeStatus,
  statusLoading,
}) {
  const [title, setTitle] = useState(item?.title || "");
  const [date, setDate] = useState(item?.date || toISODate(defaultDate));
  const [startTime, setStartTime] = useState(item?.startTime || "07:00");
  const [endTime, setEndTime] = useState(item?.endTime || "08:00");
  const [room, setRoom] = useState(item?.room || "Studio A");
  const [capacity, setCapacity] = useState(String(item?.capacity ?? 15));
  const [trainerId, setTrainerId] = useState(item?.trainerId || trainers[0]?.id || "");
  const [classType, setClassType] = useState(
    item?.classType || item?.category || trainers[0]?.permittedClassTypes?.[0] || "",
  );
  const [description, setDescription] = useState(item?.description || "");
  const [error, setError] = useState("");

  const selectedTrainer = trainers.find((trainer) => trainer.id === trainerId);
  const allowedTypes = selectedTrainer?.permittedClassTypes || [];

  function submit(event) {
    event.preventDefault();
    setError("");

    if (!title.trim() || !date || !startTime || !endTime || !room.trim()) {
      setError("Lengkapi nama kelas, tanggal, jam, dan lokasi.");
      return;
    }
    if (startTime >= endTime) {
      setError("Jam selesai harus lebih besar daripada jam mulai.");
      return;
    }
    const numericCapacity = Number(capacity);
    if (!Number.isInteger(numericCapacity) || numericCapacity < 1 || numericCapacity > 100) {
      setError("Kapasitas harus berupa angka antara 1 sampai 100.");
      return;
    }
    if (!trainerId) {
      setError("Pilih Trainer aktif terlebih dahulu.");
      return;
    }
    if (!classType) {
      setError("Trainer terpilih belum memiliki kategori kelas yang diizinkan.");
      return;
    }
    if (item && numericCapacity < Number(item.joined || 0)) {
      setError(`Kapasitas tidak boleh lebih kecil dari ${item.joined} peserta yang sudah bergabung.`);
      return;
    }

    const payload = {
      title: title.trim(),
      date,
      startTime,
      endTime,
      room: room.trim(),
      capacity: numericCapacity,
      trainerId,
      classType,
      description: description.trim(),
    };

    Promise.resolve(onSave(payload)).catch((saveError) => {
      setError(saveError.message || "Gagal menyimpan data kelas.");
    });
  }

  const canPublish = item?.status === "draft";
  const canCancel = item?.status === "published";

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#182334]/45 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget && !saving && !statusLoading) onClose();
      }}
    >
      <section
        role="dialog"
        aria-modal="true"
        aria-labelledby="class-modal-title"
        className="max-h-[92vh] w-full max-w-3xl overflow-y-auto rounded-2xl border border-[#e3e8ef] bg-white p-5 shadow-2xl sm:p-6"
      >
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#ff6b00]">
              Manajemen kelas
            </p>
            <h2 id="class-modal-title" className="mt-1 text-xl font-extrabold text-[#263346]">
              {item ? "Kelola Jadwal Kelas" : "Tambah Kelas Baru"}
            </h2>
            <p className="mt-1 text-sm text-[#7b899e]">
              {item
                ? "Perbarui informasi kelas, lihat peserta, dan atur status publikasi."
                : "Jadwal baru akan disimpan sebagai draft sampai dipublikasikan Admin."}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup dialog"
            disabled={saving || statusLoading}
            className="flex h-9 w-9 items-center justify-center rounded-full border border-[#e3e8ef] text-[#7b899e] hover:bg-[#f8fafc] disabled:opacity-50"
          >
            ×
          </button>
        </div>

        {item && (
          <div className="mt-4 flex flex-wrap items-center gap-2 rounded-lg bg-[#f8fafc] px-3 py-2 text-xs text-[#66758a]">
            <span>Status:</span>
            <span className={`rounded-full border px-2.5 py-1 font-bold ${getStatusStyle(item)}`}>
              {getStatusLabel(item)}
            </span>
            <span className="ml-auto">
              {item.joined}/{item.capacity} peserta
            </span>
          </div>
        )}

        <form onSubmit={submit} className="mt-5 space-y-4">
          <label className="block text-sm font-semibold text-[#344155]">
            Nama kelas
            <input
              autoFocus
              value={title}
              onChange={(event) => setTitle(event.target.value)}
              placeholder="Contoh: Morning Yoga"
              className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe5ed] px-3 text-sm outline-none focus:border-[#ff6b00] focus:ring-4 focus:ring-[#ff6b00]/10"
            />
          </label>

          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <label className="block text-sm font-semibold text-[#344155]">
              Tanggal
              <input
                type="date"
                value={date}
                onChange={(event) => setDate(event.target.value)}
                className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe5ed] px-3 text-sm outline-none focus:border-[#ff6b00]"
              />
            </label>
            <label className="block text-sm font-semibold text-[#344155]">
              Trainer
              <select
                value={trainerId}
                onChange={(event) => {
                  const nextTrainerId = event.target.value;
                  const nextTrainer = trainers.find((trainer) => trainer.id === nextTrainerId);
                  const nextTypes = nextTrainer?.permittedClassTypes || [];
                  setTrainerId(nextTrainerId);
                  if (!nextTypes.includes(classType)) setClassType(nextTypes[0] || "");
                }}
                disabled={!trainers.length}
                className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe5ed] bg-white px-3 text-sm outline-none focus:border-[#ff6b00] disabled:bg-slate-100"
              >
                <option value="">Pilih Trainer</option>
                {trainers.map((trainer) => (
                  <option key={trainer.id} value={trainer.id}>
                    {trainer.name}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-sm font-semibold text-[#344155]">
              Jam mulai
              <input
                type="time"
                value={startTime}
                onChange={(event) => setStartTime(event.target.value)}
                className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe5ed] px-3 text-sm outline-none focus:border-[#ff6b00]"
              />
            </label>
            <label className="block text-sm font-semibold text-[#344155]">
              Jam selesai
              <input
                type="time"
                value={endTime}
                onChange={(event) => setEndTime(event.target.value)}
                className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe5ed] px-3 text-sm outline-none focus:border-[#ff6b00]"
              />
            </label>
            <label className="block text-sm font-semibold text-[#344155]">
              Jenis kelas
              <select
                value={classType}
                onChange={(event) => setClassType(event.target.value)}
                disabled={!allowedTypes.length}
                className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe5ed] bg-white px-3 text-sm outline-none focus:border-[#ff6b00] disabled:bg-slate-100"
              >
                <option value="">Pilih jenis kelas</option>
                {item && trainerId === item.trainerId && item.category && !allowedTypes.includes(item.category) && (
                  <option value={item.category}>{item.category} (izin Trainer perlu diperbarui)</option>
                )}
                {allowedTypes.map((type) => (
                  <option key={type} value={type}>
                    {type}
                  </option>
                ))}
              </select>
              <span className="mt-1 block text-[11px] font-normal text-[#8b99ac]">
                Pilihan mengikuti izin kategori pada profil Trainer.
              </span>
            </label>
            <label className="block text-sm font-semibold text-[#344155]">
              Kapasitas peserta
              <input
                type="number"
                min="1"
                max="100"
                value={capacity}
                onChange={(event) => setCapacity(event.target.value)}
                className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe5ed] px-3 text-sm outline-none focus:border-[#ff6b00]"
              />
            </label>
            <label className="block text-sm font-semibold text-[#344155] sm:col-span-2">
              Studio / Lokasi
              <select
                value={room}
                onChange={(event) => setRoom(event.target.value)}
                className="mt-1.5 h-11 w-full rounded-lg border border-[#dfe5ed] bg-white px-3 text-sm outline-none focus:border-[#ff6b00]"
              >
                <option>Studio A</option>
                <option>Studio B</option>
                <option>Main Gym</option>
              </select>
            </label>
          </div>

          <label className="block text-sm font-semibold text-[#344155]">
            Deskripsi kelas
            <textarea
              rows="3"
              value={description}
              onChange={(event) => setDescription(event.target.value)}
              placeholder="Deskripsi singkat kelas (opsional)"
              className="mt-1.5 w-full rounded-lg border border-[#dfe5ed] px-3 py-2 text-sm outline-none focus:border-[#ff6b00]"
            />
          </label>

          {!trainers.length && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              Belum ada Trainer aktif yang dapat ditugaskan. Aktifkan profil Trainer dan atur izin jenis kelasnya terlebih dahulu.
            </p>
          )}
          {selectedTrainer && !allowedTypes.length && (
            <p className="rounded-lg border border-amber-200 bg-amber-50 px-3 py-2 text-sm text-amber-800">
              Trainer ini belum memiliki kategori kelas yang diizinkan. Kelas tidak dapat dibuat sebelum izinnya tersedia.
            </p>
          )}

          {error && (
            <p role="alert" className="rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          )}

          <div className="flex flex-col-reverse gap-2 border-t border-[#edf0f4] pt-4 sm:flex-row sm:items-center sm:justify-between">
            <span className="text-[11px] text-[#8b99ac]">
              {item ? `Dibuat: ${formatDateTime(item.createdAt)}` : "Kelas baru akan berstatus draft."}
            </span>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={onClose}
                disabled={saving || statusLoading}
                className="min-h-10 rounded-lg border border-[#dfe5ed] px-4 text-sm font-semibold text-[#526177] hover:bg-[#f8fafc] disabled:opacity-50"
              >
                Tutup
              </button>
              <button
                type="submit"
                disabled={saving || statusLoading || !trainers.length}
                className="min-h-10 rounded-lg bg-[#ff6b00] px-4 text-sm font-bold text-white transition hover:bg-[#ed6200] disabled:cursor-not-allowed disabled:opacity-50"
              >
                {saving ? "Menyimpan..." : item ? "Simpan Perubahan" : "Simpan sebagai Draft"}
              </button>
            </div>
          </div>
        </form>

        {item && (
          <section className="mt-5 border-t border-[#edf0f4] pt-5">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h3 className="text-sm font-extrabold text-[#263346]">Peserta yang Bergabung</h3>
                <p className="mt-1 text-xs text-[#8b99ac]">
                  Daftar peserta diambil dari reservasi kelas di Supabase.
                </p>
              </div>
              <span className="rounded-full bg-[#f2f5f8] px-3 py-1 text-xs font-bold text-[#526177]">
                {reservations.length} peserta
              </span>
            </div>
            {rosterLoading ? (
              <p className="mt-3 rounded-lg bg-[#f8fafc] px-3 py-4 text-sm text-[#7b899e]">
                Memuat daftar peserta...
              </p>
            ) : reservations.length ? (
              <div className="mt-3 max-h-52 overflow-auto rounded-lg border border-[#e5e9ef]">
                <table className="w-full text-left text-xs">
                  <thead className="sticky top-0 bg-[#f8fafc] text-[#7b899e]">
                    <tr>
                      <th className="px-3 py-2 font-semibold">Nama Member</th>
                      <th className="px-3 py-2 font-semibold">Email</th>
                      <th className="px-3 py-2 font-semibold">Tanggal Bergabung</th>
                    </tr>
                  </thead>
                  <tbody>
                    {reservations.map((reservation) => (
                      <tr key={reservation.id} className="border-t border-[#edf0f4]">
                        <td className="px-3 py-2 font-semibold text-[#344155]">{reservation.memberName}</td>
                        <td className="px-3 py-2 text-[#7b899e]">{reservation.memberEmail || "—"}</td>
                        <td className="px-3 py-2 whitespace-nowrap text-[#7b899e]">
                          {formatDateTime(reservation.joinedAt || reservation.createdAt)}
                        </td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            ) : (
              <p className="mt-3 rounded-lg border border-dashed border-[#dfe5ed] bg-[#fafbfc] px-4 py-5 text-sm text-[#8b99ac]">
                Belum ada Member yang bergabung pada kelas ini.
              </p>
            )}
          </section>
        )}

        {item && (canPublish || canCancel) && (
          <div className="mt-5 flex flex-wrap items-center justify-between gap-3 border-t border-[#edf0f4] pt-4">
            <p className="max-w-lg text-xs leading-5 text-[#8b99ac]">
              {canPublish
                ? "Publikasikan agar kelas berstatus tersedia dan dapat dilihat Member yang memenuhi syarat."
                : "Pembatalan akan mengubah status kelas menjadi cancelled. Periksa jadwal sebelum melanjutkan."}
            </p>
            {canPublish ? (
              <button
                type="button"
                onClick={() => Promise.resolve(onChangeStatus(item, "published")).catch((statusError) => setError(statusError.message || "Gagal mempublikasikan kelas."))}
                disabled={saving || statusLoading}
                className="min-h-10 rounded-lg bg-emerald-600 px-4 text-sm font-bold text-white hover:bg-emerald-700 disabled:opacity-50"
              >
                {statusLoading ? "Memproses..." : "Publikasikan Kelas"}
              </button>
            ) : (
              <button
                type="button"
                onClick={() => Promise.resolve(onChangeStatus(item, "cancelled")).catch((statusError) => setError(statusError.message || "Gagal membatalkan kelas."))}
                disabled={saving || statusLoading}
                className="min-h-10 rounded-lg border border-red-200 px-4 text-sm font-bold text-red-600 hover:bg-red-50 disabled:opacity-50"
              >
                {statusLoading ? "Memproses..." : "Batalkan Kelas"}
              </button>
            )}
          </div>
        )}
      </section>
    </div>
  );
}

function ClassCard({ item, onClick }) {
  const isPT = item.eventType === "personal_training";
  return (
    <button
      type="button"
      onClick={() => onClick(item)}
      className={`min-h-[132px] w-full rounded-lg border p-2 text-left text-[11px] leading-4 transition hover:-translate-y-0.5 hover:shadow-sm ${item.status === "cancelled" ? "border-red-200 bg-red-50/70" : item.status === "draft" ? "border-violet-200 bg-violet-50/60" : item.status === "completed" ? "border-slate-200 bg-slate-50" : isPT ? "border-sky-200 bg-sky-50/70" : "border-[#e2e7ee] bg-white"}`}
      aria-label={isPT ? `Lihat sesi ${item.title} bersama ${item.memberName}` : `Kelola kelas ${item.title}`}
    >
      <p className="font-semibold text-[#8090a6]">{item.time}</p>
      <h3 className="mt-1 line-clamp-2 text-xs font-extrabold leading-4 text-[#263346]">{item.title}</h3>
      <p className="mt-1 truncate text-[#7b899e]">{item.studio}</p>
      <p className="truncate text-[#7b899e]">{isPT ? `Trainer: ${item.trainer}` : item.trainer}</p>
      {isPT && <p className="truncate text-[#7b899e]">Member: {item.memberName}</p>}
      {!isPT && <p className="mt-1 font-semibold text-[#344155]">{item.joined}/{item.capacity} peserta</p>}
      <span className={`mt-1 inline-flex rounded-full border px-2 py-0.5 text-[10px] font-bold ${getStatusStyle(item)}`}>
        {getStatusLabel(item)}
      </span>
    </button>
  );
}

function WeeklyCalendar({ weekStart, selectedDate, onSelectDate, onSelectClass, classes, studioFilter }) {
  const days = DAY_NAMES.map((name, index) => ({ name, date: addDays(weekStart, index) }));
  const filtered = classes.filter((item) => studioFilter === "Semua Studio" || item.studio === studioFilter);

  return (
    <div className="overflow-x-auto rounded-xl border border-[#e3e8ef] bg-white">
      <div className="min-w-[1120px]">
        <div className="grid border-b border-[#e3e8ef]" style={{ gridTemplateColumns: "50px repeat(7,minmax(0,1fr))" }}>
          <div className="flex items-center justify-center border-r border-[#e3e8ef] px-1 py-3 text-[10px] text-[#8997aa]">WITA</div>
          {days.map(({ name, date }) => {
            const iso = toISODate(date);
            const active = iso === selectedDate;
            return (
              <button
                key={iso}
                type="button"
                onClick={() => onSelectDate(iso)}
                className={`border-r border-[#e3e8ef] px-1 py-3 text-center last:border-r-0 ${active ? "bg-[#fff0e5]" : "hover:bg-[#f8fafc]"}`}
              >
                <span className={`block text-xs ${active ? "font-semibold text-[#e85f00]" : "text-[#7b899e]"}`}>{name}</span>
                <span className={`mt-1 block text-base font-semibold ${active ? "text-[#e85f00]" : "text-[#263346]"}`}>{date.getDate()}</span>
              </button>
            );
          })}
        </div>

        {TIME_SLOTS.map((slot) => (
          <div key={slot} className="grid border-b border-[#e8ecf2] last:border-b-0" style={{ gridTemplateColumns: "50px repeat(7,minmax(0,1fr))" }}>
            <div className="border-r border-[#e3e8ef] px-1 pt-3 text-center text-[10px] text-[#8997aa]">{slot}</div>
            {days.map(({ date }) => {
              const iso = toISODate(date);
              const items = filtered.filter((item) => item.date === iso && item.slot === slot);
              return (
                <div
                  key={`${iso}-${slot}`}
                  className={`min-h-[142px] border-r border-[#e3e8ef] p-1 last:border-r-0 ${iso === selectedDate ? "bg-[#fffaf6]" : "bg-[#fcfdff]"}`}
                >
                  <div className="flex flex-col gap-1.5">
                    {items.map((item) => <ClassCard key={item.id} item={item} onClick={onSelectClass} />)}
                  </div>
                </div>
              );
            })}
          </div>
        ))}

        <div className="flex flex-wrap items-center justify-between gap-3 px-4 py-3 text-[11px] text-[#8391a5]">
          <div className="flex flex-wrap items-center gap-4">
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-emerald-600" /> Terjadwal</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-violet-500" /> Draft</span>
            <span className="inline-flex items-center gap-1.5"><span className="h-2 w-2 rounded-full bg-red-500" /> Dibatalkan</span>
          </div>
          <span>{filtered.length} agenda · Semua waktu dalam WITA</span>
        </div>
      </div>
    </div>
  );
}

function MonthlyCalendar({ weekStart, classes, studioFilter, onSelectDate, onSelectClass }) {
  const monthFirst = new Date(weekStart.getFullYear(), weekStart.getMonth(), 1);
  const monthLast = new Date(weekStart.getFullYear(), weekStart.getMonth() + 1, 0);
  const leading = (monthFirst.getDay() + 6) % 7;
  const days = Array.from(
    { length: leading + monthLast.getDate() },
    (_, index) => index < leading
      ? null
      : new Date(weekStart.getFullYear(), weekStart.getMonth(), index - leading + 1),
  );
  while (days.length % 7 !== 0) days.push(null);

  const filtered = classes.filter((item) => studioFilter === "Semua Studio" || item.studio === studioFilter);

  return (
    <div className="overflow-x-auto rounded-xl border border-[#e3e8ef] bg-white p-3 sm:p-4">
      <div className="min-w-[720px]">
        <div className="grid grid-cols-7 border-b border-[#e3e8ef] pb-2 text-center text-xs font-semibold text-[#7b899e]">
          {DAY_NAMES.map((day) => <div key={day} className="py-2">{day}</div>)}
        </div>
        <div className="grid grid-cols-7">
          {days.map((date, index) => {
            if (!date) {
              return <div key={`empty-${index}`} className="min-h-[110px] border-b border-r border-[#edf0f4] bg-[#fcfdff]" />;
            }
            const iso = toISODate(date);
            const dayClasses = filtered.filter((item) => item.date === iso);
            return (
              <div key={iso} className="min-h-[110px] border-b border-r border-[#edf0f4] p-2 text-left">
                <button
                  type="button"
                  onClick={() => onSelectDate(iso)}
                  className="text-xs font-semibold text-[#344155] hover:text-[#e85f00]"
                >
                  {date.getDate()}
                </button>
                <span className="mt-1 block text-[10px] text-[#7b899e]">{dayClasses.length} agenda</span>
                <div className="mt-1 space-y-1">
                  {dayClasses.slice(0, 3).map((item) => (
                    <button
                      key={item.id}
                      type="button"
                      onClick={() => onSelectClass(item)}
                      className="block w-full truncate rounded bg-[#f2f5f8] px-1.5 py-1 text-left text-[10px] font-semibold text-[#526177] hover:bg-[#fff0e5] hover:text-[#d85c00]"
                      title={`${item.title} · ${item.time}`}
                    >
                      {item.title}
                    </button>
                  ))}
                  {dayClasses.length > 3 && (
                    <span className="block text-[10px] text-[#8b99ac]">+{dayClasses.length - 3} agenda lainnya</span>
                  )}
                </div>
              </div>
            );
          })}
        </div>
      </div>
    </div>
  );
}

function SummaryCard({ label, value, note, icon }) {
  return (
    <article className="rounded-xl border border-[#e3e8ef] bg-white p-5">
      <div className="flex items-center justify-between text-sm text-[#7b899e]">
        <span>{label}</span>
        <AdminIcon name={icon} className="h-5 w-5" />
      </div>
      <p className="mt-3 text-3xl font-extrabold tracking-tight text-[#263346]">{value}</p>
      <p className="mt-2 text-xs text-[#8b99ac]">{note}</p>
    </article>
  );
}

function PTBookingModal({ item, onClose }) {
  const statusLabels = {
    requested: "Menunggu konfirmasi",
    confirmed: "Terkonfirmasi",
    cancellation_requested: "Menunggu pembatalan",
    completed: "Selesai",
    cancelled: "Dibatalkan",
    declined: "Ditolak",
  };

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[#182334]/45 p-4 backdrop-blur-[2px]"
      onMouseDown={(event) => {
        if (event.target === event.currentTarget) onClose();
      }}
    >
      <section role="dialog" aria-modal="true" aria-labelledby="pt-detail-title" className="w-full max-w-lg rounded-2xl border border-[#e3e8ef] bg-white p-5 shadow-2xl sm:p-6">
        <div className="flex items-start justify-between gap-3">
          <div>
            <p className="text-[10px] font-extrabold uppercase tracking-[0.14em] text-[#ff6b00]">Personal Training</p>
            <h2 id="pt-detail-title" className="mt-1 text-xl font-extrabold text-[#263346]">{item.title}</h2>
          </div>
          <button type="button" onClick={onClose} aria-label="Tutup detail" className="flex h-9 w-9 items-center justify-center rounded-full border border-[#e3e8ef] text-[#7b899e] hover:bg-[#f8fafc]">×</button>
        </div>
        <div className="mt-4 grid gap-3 rounded-xl bg-[#f8fafc] p-4 text-sm sm:grid-cols-2">
          <div><p className="text-xs text-[#8b99ac]">Trainer</p><p className="mt-1 font-bold text-[#263346]">{item.trainerName}</p></div>
          <div><p className="text-xs text-[#8b99ac]">Member</p><p className="mt-1 font-bold text-[#263346]">{item.memberName}</p><p className="text-xs text-[#7b899e]">{item.memberEmail || ""}</p></div>
          <div><p className="text-xs text-[#8b99ac]">Tanggal & waktu</p><p className="mt-1 font-semibold text-[#344155]">{fromISODate(item.date).toLocaleDateString("id-ID", { day: "numeric", month: "long", year: "numeric" })}</p><p className="text-xs text-[#7b899e]">{item.startTime}–{item.endTime} WITA</p></div>
          <div><p className="text-xs text-[#8b99ac]">Lokasi</p><p className="mt-1 font-semibold text-[#344155]">{item.room}</p></div>
          <div><p className="text-xs text-[#8b99ac]">Status</p><p className="mt-1 font-semibold text-[#344155]">{statusLabels[item.status] || item.status}</p></div>
          {item.description && <div className="sm:col-span-2"><p className="text-xs text-[#8b99ac]">Catatan sesi</p><p className="mt-1 text-[#344155]">{item.description}</p></div>}
          {item.cancellationReason && <div className="sm:col-span-2"><p className="text-xs text-[#8b99ac]">Alasan pembatalan</p><p className="mt-1 text-[#344155]">{item.cancellationReason}</p></div>}
        </div>
        <div className="mt-5 flex justify-end border-t border-[#edf0f4] pt-4">
          <button type="button" onClick={onClose} className="min-h-10 rounded-lg border border-[#dfe5ed] px-4 text-sm font-semibold text-[#526177] hover:bg-[#f8fafc]">Tutup</button>
        </div>
      </section>
    </div>
  );
}

function AdminClassSchedulePage() {
  const today = useMemo(() => new Date(), []);
  const [weekStart, setWeekStart] = useState(() => getMonday(today));
  const [selectedDate, setSelectedDate] = useState(() => toISODate(today));
  const [studioFilter, setStudioFilter] = useState("Semua Studio");
  const [viewMode, setViewMode] = useState("Minggu");

  const [classes, setClasses] = useState([]);
  const [ptBookings, setPTBookings] = useState([]);
  const [trainers, setTrainers] = useState([]);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [statusLoading, setStatusLoading] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");

  const [showModal, setShowModal] = useState(false);
  const [selectedClass, setSelectedClass] = useState(null);
  const [selectedPTBooking, setSelectedPTBooking] = useState(null);
  const [reservations, setReservations] = useState([]);
  const [rosterLoading, setRosterLoading] = useState(false);

  const refreshData = useCallback(async ({ silent = false } = {}) => {
    if (!silent) setLoading(true);
    try {
      const [classRows, trainerRows, ptRows] = await Promise.all([
        fetchStaffClasses(),
        fetchActiveClassTrainers(),
        fetchAdminPTSchedule(),
      ]);
      setClasses(classRows);
      setTrainers(trainerRows);
      setPTBookings(ptRows);
      setError("");
    } catch (refreshError) {
      setError(refreshError.message || "Gagal memuat data jadwal kelas.");
    } finally {
      if (!silent) setLoading(false);
    }
  }, []);

  useEffect(() => {
    void Promise.resolve().then(() => refreshData());

    const handleFocus = () => {
      void refreshData({ silent: true });
    };
    window.addEventListener("focus", handleFocus);

    const channel = supabase
      .channel("admin-class-schedule-live")
      .on("postgres_changes", { event: "*", schema: "public", table: "classes" }, () => {
        void refreshData({ silent: true });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "class_reservations" }, () => {
        void refreshData({ silent: true });
      })
      .on("postgres_changes", { event: "*", schema: "public", table: "pt_bookings" }, () => {
        void refreshData({ silent: true });
      })
      .subscribe();

    return () => {
      window.removeEventListener("focus", handleFocus);
      void supabase.removeChannel(channel);
    };
  }, [refreshData]);

  const classList = useMemo(
    () => [...classes.map(toCalendarClass), ...ptBookings.map(toCalendarPTBooking)]
      .filter((item) => item.status !== "cancelled"),
    [classes, ptBookings],
  );
  const weekDays = useMemo(
    () => Array.from({ length: 7 }, (_, index) => addDays(weekStart, index)),
    [weekStart],
  );
  const displayedClasses = useMemo(() => {
    const weekDateSet = new Set(weekDays.map(toISODate));
    return classList.filter((item) => (
      weekDateSet.has(item.date)
      && (studioFilter === "Semua Studio" || item.studio === studioFilter)
    ));
  }, [classList, studioFilter, weekDays]);

  const classEvents = displayedClasses.filter((item) => item.eventType !== "personal_training");
  const countableClasses = classEvents.filter((item) => item.status !== "cancelled");
  const countableEvents = displayedClasses.filter((item) => !["cancelled", "declined"].includes(item.status));
  const classParticipants = countableClasses.reduce((sum, item) => sum + item.joined, 0);
  const ptParticipants = countableEvents
    .filter((item) => item.eventType === "personal_training")
    .reduce((sum, item) => sum + item.joined, 0);
  const totalJoined = classParticipants + ptParticipants;
  const totalCapacity = countableClasses.reduce((sum, item) => sum + item.capacity, 0);
  const fillRate = totalCapacity ? Math.round((classParticipants / totalCapacity) * 100) : 0;
  const fullCount = classEvents.filter((item) => getStatusLabel(item) === "Penuh").length;
  const draftCount = displayedClasses.filter((item) => item.eventType !== "personal_training" && item.status === "draft").length;
  const monthlyLabel = weekStart.toLocaleDateString("id-ID", { month: "long", year: "numeric" });
  const studioOptions = useMemo(
    () => ["Semua Studio", ...new Set(classList.map((item) => item.studio).filter(Boolean))],
    [classList],
  );

  function moveWeek(amount) {
    setWeekStart((current) => addDays(current, amount * 7));
    setSelectedDate((current) => toISODate(addDays(fromISODate(current), amount * 7)));
  }

  function goToToday() {
    const currentDate = new Date();
    setWeekStart(getMonday(currentDate));
    setSelectedDate(toISODate(currentDate));
  }

  async function openClass(item = null) {
    if (item?.eventType === "personal_training") {
      setSelectedClass(null);
      setSelectedPTBooking(item);
      setShowModal(true);
      return;
    }
    setSelectedPTBooking(null);
    setSelectedClass(item);
    setReservations([]);
    setShowModal(true);

    if (item?.id) {
      setRosterLoading(true);
      try {
        const roster = await fetchClassReservationsForClass(item.id);
        setReservations(roster);
      } catch (rosterError) {
        setNotice(rosterError.message || "Daftar peserta tidak dapat dimuat.");
      } finally {
        setRosterLoading(false);
      }
    }
  }

  function closeModal() {
    if (saving || statusLoading) return;
    setShowModal(false);
    setSelectedClass(null);
    setSelectedPTBooking(null);
    setReservations([]);
  }

  async function handleSave(input) {
    setSaving(true);
    setNotice("");
    try {
      if (selectedClass) {
        await updateClassRecord(selectedClass.id, input);
        setNotice("Perubahan jadwal kelas berhasil disimpan.");
      } else {
        await createClassRecord(input);
        setNotice("Kelas berhasil dibuat sebagai draft. Publikasikan kelas setelah detailnya siap.");
      }
      const savedDate = input.date;
      setWeekStart(getMonday(fromISODate(savedDate)));
      setSelectedDate(savedDate);
      setViewMode("Minggu");
      await refreshData({ silent: true });
      setShowModal(false);
      setSelectedClass(null);
      setReservations([]);
    } finally {
      setSaving(false);
    }
  }

  async function handleChangeStatus(item, nextStatus) {
    const actionLabel = nextStatus === "published" ? "mempublikasikan" : "membatalkan";
    const confirmed = window.confirm(`Yakin ingin ${actionLabel} kelas "${item.title}"?`);
    if (!confirmed) return;

    setStatusLoading(true);
    setNotice("");
    try {
      await setAdminClassStatus(item.id, nextStatus);
      setNotice(
        nextStatus === "published"
          ? `Kelas "${item.title}" berhasil dipublikasikan.`
          : `Kelas "${item.title}" berhasil dibatalkan.`,
      );
      await refreshData({ silent: true });
      setShowModal(false);
      setSelectedClass(null);
      setReservations([]);
    } finally {
      setStatusLoading(false);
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
            <span className="font-semibold text-[#263346]">Jadwal Kelas</span>
          </div>
        </header>

        <div className="mx-auto max-w-[1880px] px-4 pb-8 pt-6 sm:px-6 lg:px-7 lg:pt-7">
          <div className="mb-6 flex flex-col gap-4 sm:flex-row sm:items-center sm:justify-between">
            <div>
              <h1 className="text-2xl font-extrabold tracking-tight text-[#263346] sm:text-[30px]">
                Jadwal Kelas & Personal Training
              </h1>
              <p className="mt-2 text-sm text-[#7b899e]">
                Pantau kelas dari Trainer, sesi Personal Training, dan peserta yang terdaftar.
              </p>
            </div>
            <button
              type="button"
              onClick={() => {
                setNotice("");
                void openClass(null);
              }}
              className="inline-flex min-h-11 items-center justify-center gap-2 self-start rounded-lg bg-[#ff6b00] px-5 text-sm font-bold text-white shadow-sm transition hover:bg-[#ed6200] focus-visible:outline-none focus-visible:ring-4 focus-visible:ring-[#ff6b00]/20 sm:self-auto"
            >
              <span className="text-lg leading-none">+</span> Tambah Kelas
            </button>
          </div>

          {notice && (
            <div
              role="status"
              className="mb-3 flex items-start justify-between gap-3 rounded-lg border border-[#b7efd1] bg-[#effbf5] px-4 py-3 text-sm text-emerald-800"
            >
              <span>{notice}</span>
              <button type="button" onClick={() => setNotice("")} aria-label="Tutup pemberitahuan">×</button>
            </div>
          )}
          {error && (
            <div role="alert" className="mb-3 flex items-start justify-between gap-3 rounded-lg border border-red-200 bg-red-50 px-4 py-3 text-sm text-red-700">
              <span>{error}</span>
              <button type="button" onClick={() => setError("")} aria-label="Tutup pemberitahuan">×</button>
            </div>
          )}
          <div className="grid grid-cols-1 items-start gap-5 2xl:grid-cols-[minmax(0,1fr)_300px]">
            <section className="min-w-0">
              <div className="mb-3 flex flex-col gap-3 rounded-xl border border-[#e3e8ef] bg-white p-3 sm:flex-row sm:items-center sm:justify-between">
                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => moveWeek(-1)}
                    aria-label="Minggu sebelumnya"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#e0e6ee] text-[#66758a] transition hover:border-[#ff6b00] hover:text-[#e85f00]"
                  >
                    ‹
                  </button>
                  <span className="min-w-[175px] text-sm font-semibold text-[#344155]">
                    {viewMode === "Minggu" ? dateRangeLabel(weekStart) : monthlyLabel}
                  </span>
                  <button
                    type="button"
                    onClick={() => moveWeek(1)}
                    aria-label="Minggu berikutnya"
                    className="flex h-9 w-9 items-center justify-center rounded-lg border border-[#e0e6ee] text-[#66758a] transition hover:border-[#ff6b00] hover:text-[#e85f00]"
                  >
                    ›
                  </button>
                  <button
                    type="button"
                    onClick={goToToday}
                    className="h-9 rounded-lg border border-[#e0e6ee] px-3 text-sm font-semibold text-[#344155] transition hover:border-[#ff6b00] hover:text-[#e85f00]"
                  >
                    Hari ini
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <label className="flex h-9 items-center gap-2 rounded-lg border border-[#e0e6ee] bg-white px-3 text-sm text-[#344155]">
                    <AdminIcon name="activity" className="h-4 w-4 text-[#7b899e]" />
                    <select
                      aria-label="Filter studio"
                      value={studioFilter}
                      onChange={(event) => setStudioFilter(event.target.value)}
                      className="max-w-[145px] bg-transparent text-sm font-semibold outline-none"
                    >
                      {studioOptions.map((option) => <option key={option}>{option}</option>)}
                    </select>
                  </label>
                  <div className="inline-flex rounded-lg bg-[#f2f5f8] p-1">
                    <button
                      type="button"
                      onClick={() => setViewMode("Minggu")}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold ${viewMode === "Minggu" ? "bg-white text-[#263346] shadow-sm" : "text-[#7b899e]"}`}
                    >
                      Minggu
                    </button>
                    <button
                      type="button"
                      onClick={() => setViewMode("Bulan")}
                      className={`rounded-md px-3 py-1.5 text-xs font-semibold ${viewMode === "Bulan" ? "bg-white text-[#263346] shadow-sm" : "text-[#7b899e]"}`}
                    >
                      Bulan
                    </button>
                  </div>
                </div>
              </div>

              {loading ? (
                <div className="flex min-h-[420px] items-center justify-center rounded-xl border border-[#e3e8ef] bg-white text-sm text-[#7b899e]">
                  Memuat kelas dan sesi Personal Training dari Supabase...
                </div>
              ) : viewMode === "Minggu" ? (
                <WeeklyCalendar
                  weekStart={weekStart}
                  selectedDate={selectedDate}
                  onSelectDate={setSelectedDate}
                  onSelectClass={(item) => {
                    setNotice("");
                    void openClass(item);
                  }}
                  classes={displayedClasses}
                  studioFilter={studioFilter}
                />
              ) : (
                <MonthlyCalendar
                  weekStart={weekStart}
                  classes={classList}
                  studioFilter={studioFilter}
                  onSelectDate={(date) => {
                    setSelectedDate(date);
                    setWeekStart(getMonday(fromISODate(date)));
                    setViewMode("Minggu");
                  }}
                  onSelectClass={(item) => {
                    setNotice("");
                    void openClass(item);
                  }}
                />
              )}
              {!loading && displayedClasses.length === 0 && viewMode === "Minggu" && (
                <p className="mt-3 rounded-lg border border-dashed border-[#dfe5ed] bg-white px-4 py-5 text-center text-sm text-[#8b99ac]">
                  Belum ada kelas atau sesi Personal Training pada minggu ini untuk filter yang dipilih.
                </p>
              )}
            </section>

            <aside className="space-y-4">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-[#344155]">Ringkasan Minggu Ini</h2>
                <button
                  type="button"
                  onClick={() => void refreshData()}
                  disabled={loading}
                  className="rounded-md px-2 py-1 text-xs font-semibold text-[#e85f00] hover:bg-[#fff0e5] disabled:opacity-50"
                >
                  Perbarui
                </button>
              </div>

              <SummaryCard
                label="Kelas & Sesi Minggu Ini"
                value={displayedClasses.length}
                note={`${draftCount} kelas menunggu publikasi · termasuk sesi Personal Training`}
                icon="calendar"
              />
              <SummaryCard
                label="Peserta Bergabung"
                value={totalJoined.toLocaleString("id-ID")}
                note={`${fullCount} kelas penuh · termasuk Member booking PT`}
                icon="users"
              />

              <article className="rounded-xl border border-[#e3e8ef] bg-white p-5">
                <div className="flex items-center justify-between gap-2 text-sm text-[#7b899e]">
                  <span>Keterisian kapasitas</span>
                  <strong className="text-[#344155]">{fillRate}%</strong>
                </div>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-[#edf1f5]">
                  <div className="h-full rounded-full bg-[#ff6b00] transition-all" style={{ width: `${Math.min(fillRate, 100)}%` }} />
                </div>
                <p className="mt-3 text-xs text-[#8b99ac]">
                  {classParticipants} dari {totalCapacity} spot kapasitas kelas yang tidak dibatalkan telah terisi.
                </p>
              </article>
            </aside>
          </div>

          <footer className="flex flex-col gap-2 pt-6 text-[11px] text-[#a2adbc] sm:flex-row sm:items-center sm:justify-between">
            <span>© 2026 BugarHub • Admin workspace</span>
            <span>Kelas dan booking PT tersinkron dari Supabase · WITA</span>
          </footer>
          <p className="mt-2 rounded-lg border border-[#dfe5ed] bg-white px-3 py-2 text-xs leading-5 text-[#718096]">
            Catatan: kelas dan booking Personal Training berasal dari Supabase. Klik kelas untuk melihat daftar Member dan mengelola detailnya; klik sesi PT untuk melihat Trainer dan Member.
          </p>
        </div>
      </div>

      {showModal && selectedPTBooking && (
        <PTBookingModal item={selectedPTBooking} onClose={closeModal} />
      )}
      {showModal && !selectedPTBooking && (
        <ClassModal
          key={selectedClass?.id || "new-class"}
          item={selectedClass ? toCalendarClass(selectedClass) : null}
          trainers={trainers}
          defaultDate={fromISODate(selectedDate)}
          reservations={reservations}
          rosterLoading={rosterLoading}
          saving={saving}
          statusLoading={statusLoading}
          onClose={closeModal}
          onSave={handleSave}
          onChangeStatus={handleChangeStatus}
        />
      )}
    </main>
  );
}

export default AdminClassSchedulePage;
