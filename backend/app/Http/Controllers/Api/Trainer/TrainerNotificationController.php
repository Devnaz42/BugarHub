<?php

namespace App\Http\Controllers\Api\Trainer;

use App\Http\Controllers\Controller;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

/**
 * Menggabungkan kejadian nyata dari database yang relevan untuk PT/Coach yang sedang login
 * menjadi daftar notifikasi. Status dibaca/belum dibaca disimpan di sisi frontend (localStorage),
 * sehingga tidak ada perubahan skema database.
 */
class TrainerNotificationController extends Controller
{
    private const GYM_TIMEZONE = 'Asia/Makassar';
    private const LOOKBACK_DAYS = 60;
    private const MAX_ITEMS = 60;

    public function index(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');
        $trainerId = (string) $authUser['id'];
        $since = CarbonImmutable::now('UTC')->subDays(self::LOOKBACK_DAYS);

        $items = array_merge(
            $this->requestDecisions($trainerId, $since),
            $this->bookingEvents($trainerId, $since),
            $this->classReservationEvents($trainerId, $since),
            $this->classStatusEvents($trainerId, $since),
        );

        usort($items, static fn (array $a, array $b): int => strcmp($b['sortKey'], $a['sortKey']));
        $items = array_slice($items, 0, self::MAX_ITEMS);
        $items = array_map(static function (array $item): array {
            unset($item['sortKey']);
            return $item;
        }, $items);

        return response()->json(['notifications' => array_values($items)]);
    }

    private function iso(mixed $value): string
    {
        if (! $value) {
            return '';
        }

        try {
            return CarbonImmutable::parse((string) $value)->utc()->toIso8601String();
        } catch (\Throwable) {
            return (string) $value;
        }
    }

    private function sortKey(mixed $value): string
    {
        try {
            return CarbonImmutable::parse((string) $value)->utc()->format('Y-m-d H:i:s.u');
        } catch (\Throwable) {
            return '';
        }
    }

    private function dateLabel(mixed $date): string
    {
        try {
            return CarbonImmutable::parse((string) $date)->locale('id')->translatedFormat('D, d M Y');
        } catch (\Throwable) {
            return (string) $date;
        }
    }

    private function timeLabel(mixed $time): string
    {
        return substr((string) $time, 0, 5);
    }

    private function item(string $id, string $type, string $title, string $message, mixed $at, string $to, ?string $note = null): array
    {
        return [
            'id' => $id,
            'type' => $type,
            'title' => $title,
            'message' => $message,
            'note' => $note !== null && trim($note) !== '' ? trim($note) : null,
            'createdAt' => $this->iso($at),
            'to' => $to,
            'sortKey' => $this->sortKey($at),
        ];
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function requestDecisions(string $trainerId, CarbonImmutable $since): array
    {
        $rows = DB::table('trainer_admin_requests')
            ->select(['id', 'request_type', 'category', 'status', 'reviewed_at', 'resolution_note'])
            ->where('trainer_id', $trainerId)
            ->whereIn('status', ['approved', 'rejected'])
            ->whereNotNull('reviewed_at')
            ->where('reviewed_at', '>=', $since->toIso8601String())
            ->get();

        $items = [];
        foreach ($rows as $row) {
            $approved = (string) $row->status === 'approved';
            $decision = $approved ? 'approved' : 'rejected';
            $note = $row->resolution_note !== null ? (string) $row->resolution_note : null;

            if ((string) $row->request_type === 'profile_change') {
                $items[] = $this->item(
                    "profile_change:{$row->id}:{$decision}",
                    $approved ? 'profile_approved' : 'profile_rejected',
                    $approved ? 'Perubahan profil disetujui' : 'Perubahan profil ditolak',
                    $approved
                        ? 'Admin menyetujui permintaan perubahan profilmu. Profil aktif sudah diperbarui.'
                        : 'Admin menolak permintaan perubahan profilmu. Kamu dapat memperbarui data dan mengajukan kembali.',
                    $row->reviewed_at,
                    '/trainer/profile',
                    $note,
                );
            } elseif ((string) $row->request_type === 'class_permission') {
                $category = (string) ($row->category ?: 'kelas');
                $items[] = $this->item(
                    "class_permission:{$row->id}:{$decision}",
                    $approved ? 'permission_approved' : 'permission_rejected',
                    $approved ? 'Izin kelas disetujui' : 'Izin kelas ditolak',
                    $approved
                        ? "Admin menyetujui izin untuk mengelola kelas {$category}."
                        : "Admin menolak permintaan izin kelas {$category}.",
                    $row->reviewed_at,
                    '/trainer/classes',
                    $note,
                );
            }
        }

        return $items;
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function bookingEvents(string $trainerId, CarbonImmutable $since): array
    {
        $rows = DB::table('pt_bookings as b')
            ->leftJoin('profiles as m', 'm.id', '=', 'b.member_id')
            ->select([
                'b.id', 'b.booking_date', 'b.start_time', 'b.end_time', 'b.status', 'b.previous_status',
                'b.cancellation_reason', 'b.created_at', 'b.updated_at', 'm.full_name as member_name',
            ])
            ->where('b.trainer_id', $trainerId)
            ->where(function ($query) use ($since): void {
                $query->where('b.created_at', '>=', $since->toIso8601String())
                    ->orWhere('b.updated_at', '>=', $since->toIso8601String());
            })
            ->get();

        $items = [];
        foreach ($rows as $row) {
            $member = (string) ($row->member_name ?: 'Member');
            $when = $this->dateLabel($row->booking_date).', '.$this->timeLabel($row->start_time).'–'.$this->timeLabel($row->end_time);
            $status = (string) $row->status;
            $reason = $row->cancellation_reason !== null ? (string) $row->cancellation_reason : null;

            // Booking baru dari member (semua booking PT langsung terkonfirmasi saat dibuat).
            if ($row->created_at && CarbonImmutable::parse((string) $row->created_at)->utc()->greaterThanOrEqualTo($since)) {
                $items[] = $this->item(
                    "pt_booking_new:{$row->id}",
                    'booking_new',
                    'Booking PT baru',
                    "{$member} mengambil sesi PT pada {$when}.",
                    $row->created_at,
                    '/trainer/bookings',
                );
            }

            if ($status === 'cancellation_requested') {
                $items[] = $this->item(
                    "pt_cancel_pending:{$row->id}:".$this->sortKey($row->updated_at),
                    'cancellation_pending',
                    'Pembatalan sesi menunggu Admin',
                    "Sesi {$member} pada {$when} sedang diajukan pembatalan dan menunggu keputusan Admin.",
                    $row->updated_at,
                    '/trainer/bookings',
                    $reason,
                );
            } elseif ($status === 'cancelled') {
                $items[] = $this->item(
                    "pt_cancelled:{$row->id}",
                    'booking_cancelled',
                    'Pembatalan sesi disetujui',
                    "Sesi {$member} pada {$when} telah dibatalkan setelah disetujui Admin.",
                    $row->updated_at,
                    '/trainer/bookings',
                    $reason,
                );
            } elseif ($status === 'confirmed' && ! empty($row->previous_status)) {
                // Jejak lama: pembatalan yang ditolak Admin sebelum alasan pembatalan dibersihkan.
                $items[] = $this->item(
                    "pt_cancel_rejected:{$row->id}:".$this->sortKey($row->updated_at),
                    'cancellation_rejected',
                    'Pembatalan sesi ditolak',
                    "Pengajuan pembatalan sesi {$member} pada {$when} ditolak Admin. Sesi kembali aktif.",
                    $row->updated_at,
                    '/trainer/bookings',
                );
            }
        }

        return $items;
    }

    /**
     * @return array<int, array<string, mixed>>
     */
    private function classReservationEvents(string $trainerId, CarbonImmutable $since): array
    {
        $rows = DB::table('class_reservations as cr')
            ->join('classes as c', 'c.id', '=', 'cr.class_id')
            ->leftJoin('profiles as p', 'p.id', '=', 'cr.member_id')
            ->select([
                'cr.id', 'cr.status', 'cr.joined_at', 'cr.cancelled_at',
                'c.title', 'c.class_date', 'c.start_time', 'p.full_name as member_name',
            ])
            ->where('c.trainer_id', $trainerId)
            ->where(function ($query) use ($since): void {
                $query->where('cr.joined_at', '>=', $since->toIso8601String())
                    ->orWhere('cr.cancelled_at', '>=', $since->toIso8601String());
            })
            ->get();

        $items = [];
        foreach ($rows as $row) {
            $member = (string) ($row->member_name ?: 'Member');
            $title = (string) ($row->title ?: 'Kelas BugarHub');
            $when = $this->dateLabel($row->class_date).', '.$this->timeLabel($row->start_time);

            if ($row->joined_at && CarbonImmutable::parse((string) $row->joined_at)->utc()->greaterThanOrEqualTo($since)) {
                $items[] = $this->item(
                    "class_join:{$row->id}",
                    'class_member_joined',
                    'Member bergabung ke kelas',
                    "{$member} bergabung ke kelas {$title} ({$when}).",
                    $row->joined_at,
                    '/trainer/classes',
                );
            }

            if ((string) $row->status === 'cancelled' && $row->cancelled_at
                && CarbonImmutable::parse((string) $row->cancelled_at)->utc()->greaterThanOrEqualTo($since)) {
                $items[] = $this->item(
                    "class_cancel:{$row->id}",
                    'class_member_cancelled',
                    'Member membatalkan kelas',
                    "{$member} membatalkan keikutsertaan di kelas {$title} ({$when}).",
                    $row->cancelled_at,
                    '/trainer/classes',
                );
            }
        }

        return $items;
    }

    /**
     * Perubahan status publikasi kelas oleh Admin (kelas dibuat PT sebagai draft).
     *
     * @return array<int, array<string, mixed>>
     */
    private function classStatusEvents(string $trainerId, CarbonImmutable $since): array
    {
        $rows = DB::table('classes')
            ->select(['id', 'title', 'class_date', 'start_time', 'status', 'updated_at'])
            ->where('trainer_id', $trainerId)
            ->whereIn('status', ['published', 'cancelled'])
            ->where('updated_at', '>=', $since->toIso8601String())
            ->whereRaw('updated_at > created_at')
            ->get();

        $items = [];
        foreach ($rows as $row) {
            $title = (string) ($row->title ?: 'Kelas BugarHub');
            $when = $this->dateLabel($row->class_date).', '.$this->timeLabel($row->start_time);
            $published = (string) $row->status === 'published';

            $items[] = $this->item(
                'class_status:'.$row->id.':'.$row->status.':'.$this->sortKey($row->updated_at),
                $published ? 'class_published' : 'class_cancelled',
                $published ? 'Kelas dipublikasikan Admin' : 'Kelas dibatalkan Admin',
                $published
                    ? "Kelas {$title} ({$when}) sudah dipublikasikan atau diperbarui dan dapat dilihat Member."
                    : "Kelas {$title} ({$when}) dibatalkan oleh Admin.",
                $row->updated_at,
                '/trainer/classes',
            );
        }

        return $items;
    }
}
