<?php

namespace App\Http\Controllers\Api\Trainer;

use App\Exceptions\ApiBusinessException;
use App\Http\Controllers\Controller;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class TrainerWorkspaceController extends Controller
{
    private const GYM_TIMEZONE = 'Asia/Makassar';

    public function classes(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');
        $trainerId = (string) $authUser['id'];
        $trainerName = (string) ($authUser['full_name'] ?? 'PT/Coach');

        $rows = DB::table('classes')
            ->where('trainer_id', $trainerId)
            ->orderBy('class_date')
            ->orderBy('start_time')
            ->get();

        $classes = $rows->map(fn (object $row): array => $this->mapClass($row, $trainerName))->values();

        return response()->json(['classes' => $classes]);
    }

    public function storeClass(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');
        $trainerId = (string) $authUser['id'];

        $validated = $request->validate([
            'title' => ['required', 'string', 'min:2', 'max:150'],
            'classType' => ['required_without:category', 'string', 'max:80'],
            'category' => ['required_without:classType', 'string', 'max:80'],
            'description' => ['nullable', 'string', 'max:1000'],
            'date' => ['required', 'date_format:Y-m-d'],
            'startTime' => ['required', 'regex:/^\d{2}:\d{2}(:\d{2})?$/'],
            'endTime' => ['required', 'regex:/^\d{2}:\d{2}(:\d{2})?$/'],
            'room' => ['nullable', 'string', 'max:120'],
            'capacity' => ['required', 'integer', 'min:1', 'max:100'],
        ]);

        $startTime = substr($validated['startTime'], 0, 5);
        $endTime = substr($validated['endTime'], 0, 5);

        if ($startTime >= $endTime) {
            throw new ApiBusinessException('Jam selesai harus lebih besar dari jam mulai.', 422, 'invalid_time_range');
        }

        $id = (string) Str::uuid();
        $now = now()->toIso8601String();

        DB::table('classes')->insert([
            'id' => $id,
            'title' => trim($validated['title']),
            'class_type' => trim((string) ($validated['classType'] ?? $validated['category'])),
            'description' => trim((string) ($validated['description'] ?? '')) ?: null,
            'trainer_id' => $trainerId,
            'class_date' => $validated['date'],
            'start_time' => "{$startTime}:00",
            'end_time' => "{$endTime}:00",
            'location' => trim((string) ($validated['room'] ?? '')) ?: null,
            'capacity' => (int) $validated['capacity'],
            'enrolled_count' => 0,
            'status' => 'draft',
            'created_by' => $trainerId,
            'created_at' => $now,
            'updated_at' => $now,
        ]);

        $created = DB::table('classes')->where('id', $id)->first();

        return response()->json([
            'message' => 'Kelas baru berhasil diajukan sebagai draft.',
            'class' => $this->mapClass($created, (string) ($authUser['full_name'] ?? 'PT/Coach')),
        ], 201);
    }

    public function updateClass(Request $request, string $classId): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');
        $trainerId = (string) $authUser['id'];

        $existing = DB::table('classes')
            ->where('id', $classId)
            ->where('trainer_id', $trainerId)
            ->first();

        if (! $existing) {
            return response()->json(['message' => 'Kelas tidak ditemukan atau bukan milik akun ini.'], 404);
        }

        $validated = $request->validate([
            'title' => ['sometimes', 'string', 'min:2', 'max:150'],
            'classType' => ['sometimes', 'string', 'max:80'],
            'category' => ['sometimes', 'string', 'max:80'],
            'description' => ['sometimes', 'nullable', 'string', 'max:1000'],
            'date' => ['sometimes', 'date_format:Y-m-d'],
            'startTime' => ['sometimes', 'regex:/^\d{2}:\d{2}(:\d{2})?$/'],
            'endTime' => ['sometimes', 'regex:/^\d{2}:\d{2}(:\d{2})?$/'],
            'room' => ['sometimes', 'nullable', 'string', 'max:120'],
            'capacity' => ['sometimes', 'integer', 'min:1', 'max:100'],
        ]);

        $payload = [];
        if (array_key_exists('title', $validated)) {
            $payload['title'] = trim($validated['title']);
        }
        if (array_key_exists('classType', $validated) || array_key_exists('category', $validated)) {
            $payload['class_type'] = trim((string) ($validated['classType'] ?? $validated['category']));
        }
        if (array_key_exists('description', $validated)) {
            $payload['description'] = trim((string) ($validated['description'] ?? '')) ?: null;
        }
        if (array_key_exists('date', $validated)) {
            $payload['class_date'] = $validated['date'];
        }
        if (array_key_exists('startTime', $validated)) {
            $payload['start_time'] = substr($validated['startTime'], 0, 5).':00';
        }
        if (array_key_exists('endTime', $validated)) {
            $payload['end_time'] = substr($validated['endTime'], 0, 5).':00';
        }
        if (array_key_exists('room', $validated)) {
            $payload['location'] = trim((string) ($validated['room'] ?? '')) ?: null;
        }
        if (array_key_exists('capacity', $validated)) {
            $payload['capacity'] = (int) $validated['capacity'];
        }

        if ($payload === []) {
            throw new ApiBusinessException('Tidak ada perubahan data kelas.', 422, 'no_changes');
        }

        $effectiveStart = substr((string) ($payload['start_time'] ?? $existing->start_time), 0, 5);
        $effectiveEnd = substr((string) ($payload['end_time'] ?? $existing->end_time), 0, 5);
        if ($effectiveStart >= $effectiveEnd) {
            throw new ApiBusinessException('Jam selesai harus lebih besar dari jam mulai.', 422, 'invalid_time_range');
        }

        $payload['updated_at'] = now()->toIso8601String();

        DB::table('classes')->where('id', $classId)->update($payload);
        $updated = DB::table('classes')->where('id', $classId)->first();

        return response()->json([
            'message' => 'Kelas berhasil diperbarui.',
            'class' => $this->mapClass($updated, (string) ($authUser['full_name'] ?? 'PT/Coach')),
        ]);
    }

    public function classParticipants(Request $request, string $classId): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $classExists = DB::table('classes')
            ->where('id', $classId)
            ->where('trainer_id', $authUser['id'])
            ->exists();

        if (! $classExists) {
            return response()->json(['message' => 'Kelas tidak ditemukan atau bukan milikmu.'], 404);
        }

        $rows = DB::table('class_reservations as cr')
            ->leftJoin('profiles as p', 'p.id', '=', 'cr.member_id')
            ->select([
                'cr.id as reservation_id',
                'cr.member_id',
                'cr.joined_at',
                'p.full_name as member_name',
                'p.email as member_email',
            ])
            ->where('cr.class_id', $classId)
            ->where('cr.status', 'joined')
            ->orderBy('cr.joined_at')
            ->get()
            ->map(static fn (object $item): array => [
                'id' => (string) $item->reservation_id,
                'classId' => $classId,
                'memberId' => (string) $item->member_id,
                'memberName' => (string) ($item->member_name ?: 'Member BugarHub'),
                'memberEmail' => (string) ($item->member_email ?? ''),
                'status' => 'joined',
                'createdAt' => $item->joined_at,
                'joinedAt' => $item->joined_at,
            ])
            ->values();

        return response()->json(['participants' => $rows]);
    }

    public function allClassParticipants(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');
        $trainerId = (string) $authUser['id'];
        $trainerName = (string) ($authUser['full_name'] ?? 'PT/Coach');

        $rows = DB::table('class_reservations as cr')
            ->join('classes as c', 'c.id', '=', 'cr.class_id')
            ->leftJoin('profiles as p', 'p.id', '=', 'cr.member_id')
            ->select([
                'cr.id as reservation_id',
                'cr.class_id',
                'cr.member_id',
                'cr.joined_at',
                'p.full_name as member_name',
                'p.email as member_email',
                'c.title',
                'c.class_type',
                'c.class_date',
                'c.start_time',
                'c.end_time',
                'c.location',
                'c.status as class_status',
            ])
            ->where('c.trainer_id', $trainerId)
            ->where('cr.status', 'joined')
            ->orderBy('c.class_date')
            ->orderBy('c.start_time')
            ->get()
            ->map(static fn (object $row): array => [
                'id' => (string) $row->reservation_id,
                'classId' => (string) $row->class_id,
                'memberId' => (string) $row->member_id,
                'memberName' => (string) ($row->member_name ?: 'Member BugarHub'),
                'memberEmail' => (string) ($row->member_email ?? ''),
                'status' => 'confirmed',
                'reservationType' => 'trainer_class',
                'trainerId' => $trainerId,
                'trainerName' => $trainerName,
                'className' => (string) ($row->title ?: 'Kelas BugarHub'),
                'category' => (string) ($row->class_type ?: 'Fitness'),
                'date' => (string) $row->class_date,
                'dateISO' => (string) $row->class_date,
                'startTime' => substr((string) $row->start_time, 0, 5),
                'endTime' => substr((string) $row->end_time, 0, 5),
                'room' => (string) ($row->location ?: 'Gym BugarHub'),
                'classStatus' => (string) $row->class_status,
                'createdAt' => $row->joined_at,
                'joinedAt' => $row->joined_at,
            ])
            ->values();

        return response()->json(['participants' => $rows]);
    }

    public function ptBookings(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $rows = DB::table('pt_bookings as b')
            ->leftJoin('profiles as m', 'm.id', '=', 'b.member_id')
            ->select([
                'b.id as booking_id',
                'b.trainer_id',
                'b.member_id',
                'm.full_name as member_name',
                'b.booking_date',
                'b.start_time',
                'b.end_time',
                'b.activity',
                'b.location',
                'b.note',
                'b.status as booking_status',
                'b.previous_status',
                'b.cancellation_reason',
                'b.pt_credit_charged',
                'b.refund_processed',
                'b.created_at',
            ])
            ->where('b.trainer_id', $authUser['id'])
            ->orderBy('b.booking_date')
            ->orderBy('b.start_time')
            ->get()
            ->map(static fn (object $row): array => [
                'id' => (string) $row->booking_id,
                'booking_id' => (string) $row->booking_id,
                'trainerId' => (string) $row->trainer_id,
                'trainer_id' => (string) $row->trainer_id,
                'memberId' => (string) $row->member_id,
                'member_id' => (string) $row->member_id,
                'member' => (string) ($row->member_name ?: 'Member BugarHub'),
                'member_name' => (string) ($row->member_name ?: 'Member BugarHub'),
                'type' => (string) ($row->activity ?: 'Personal Training'),
                'activity' => (string) ($row->activity ?: 'Personal Training'),
                'date' => (string) $row->booking_date,
                'booking_date' => (string) $row->booking_date,
                'startTime' => substr((string) $row->start_time, 0, 5),
                'start_time' => substr((string) $row->start_time, 0, 5),
                'endTime' => substr((string) $row->end_time, 0, 5),
                'end_time' => substr((string) $row->end_time, 0, 5),
                'room' => (string) ($row->location ?: 'Area Gym BugarHub'),
                'location' => (string) ($row->location ?: 'Area Gym BugarHub'),
                'status' => (string) $row->booking_status,
                'booking_status' => (string) $row->booking_status,
                'note' => (string) ($row->note ?? ''),
                'cancellationReason' => (string) ($row->cancellation_reason ?? ''),
                'cancellation_reason' => (string) ($row->cancellation_reason ?? ''),
                'previousStatusBeforeCancellation' => $row->previous_status,
                'previous_status' => $row->previous_status,
                'ptCreditCharged' => (bool) $row->pt_credit_charged,
                'pt_credit_charged' => (bool) $row->pt_credit_charged,
                'refundProcessed' => (bool) $row->refund_processed,
                'refund_processed' => (bool) $row->refund_processed,
                'createdAt' => $row->created_at,
                'created_at' => $row->created_at,
                'kind' => 'pt',
            ])
            ->values();

        return response()->json(['bookings' => $rows]);
    }

    public function completePtBooking(Request $request, string $bookingId): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        DB::transaction(function () use ($authUser, $bookingId): void {
            $booking = DB::table('pt_bookings')
                ->where('id', $bookingId)
                ->lockForUpdate()
                ->first();

            if (! $booking) {
                throw new ApiBusinessException('Booking Personal Trainer tidak ditemukan.', 404, 'booking_not_found');
            }

            if ((string) $booking->trainer_id !== (string) $authUser['id']) {
                throw new ApiBusinessException('Kamu tidak memiliki akses untuk menyelesaikan sesi ini.', 403, 'forbidden');
            }

            if ((string) $booking->status === 'completed') {
                return;
            }

            if ((string) $booking->status !== 'confirmed') {
                throw new ApiBusinessException('Hanya sesi terkonfirmasi yang dapat ditandai selesai.', 422, 'invalid_status');
            }

            $endTime = substr((string) $booking->end_time, 0, 5);
            $sessionEnd = CarbonImmutable::createFromFormat('Y-m-d H:i', "{$booking->booking_date} {$endTime}", self::GYM_TIMEZONE);
            $gymNow = CarbonImmutable::now(self::GYM_TIMEZONE);

            if ($gymNow->lessThan($sessionEnd)) {
                throw new ApiBusinessException(
                    'Sesi hanya dapat ditandai selesai setelah waktu sesi berakhir.',
                    422,
                    'session_not_ended'
                );
            }

            DB::table('pt_bookings')
                ->where('id', $bookingId)
                ->update(['status' => 'completed']);
        });

        return response()->json(['message' => 'Sesi Personal Trainer berhasil ditandai selesai.']);
    }

    public function requestPtCancellation(Request $request, string $bookingId): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $validated = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        DB::transaction(function () use ($authUser, $bookingId, $validated): void {
            $booking = DB::table('pt_bookings')
                ->where('id', $bookingId)
                ->lockForUpdate()
                ->first();

            if (! $booking) {
                throw new ApiBusinessException('Booking Personal Trainer tidak ditemukan.', 404, 'booking_not_found');
            }

            if ((string) $booking->trainer_id !== (string) $authUser['id']) {
                throw new ApiBusinessException('Kamu tidak memiliki akses untuk membatalkan sesi ini.', 403, 'forbidden');
            }

            if ((string) $booking->status === 'cancellation_requested') {
                return;
            }

            if ((string) $booking->status !== 'confirmed') {
                throw new ApiBusinessException('Hanya booking terkonfirmasi yang dapat diajukan pembatalannya.', 422, 'invalid_status');
            }

            DB::table('pt_bookings')
                ->where('id', $bookingId)
                ->update([
                    'previous_status' => $booking->status,
                    'status' => 'cancellation_requested',
                    'cancellation_reason' => trim($validated['reason']),
                ]);
        });

        return response()->json(['message' => 'Permintaan pembatalan sesi PT berhasil diajukan ke Admin.']);
    }

    /**
     * @return array<string, mixed>
     */
    private function mapClass(object $row, string $trainerName): array
    {
        return [
            'id' => (string) $row->id,
            'title' => (string) $row->title,
            'category' => (string) $row->class_type,
            'classType' => (string) $row->class_type,
            'description' => (string) ($row->description ?? ''),
            'trainerId' => (string) $row->trainer_id,
            'trainerName' => $trainerName,
            'date' => (string) $row->class_date,
            'dateISO' => (string) $row->class_date,
            'startTime' => substr((string) ($row->start_time ?? ''), 0, 5),
            'endTime' => substr((string) ($row->end_time ?? ''), 0, 5),
            'room' => (string) ($row->location ?: 'Gym BugarHub'),
            'capacity' => (int) $row->capacity,
            'students' => (int) $row->enrolled_count,
            'enrolledCount' => (int) $row->enrolled_count,
            'status' => (string) $row->status,
            'createdBy' => $row->created_by ? (string) $row->created_by : null,
            'createdAt' => $row->created_at,
            'updatedAt' => $row->updated_at,
        ];
    }
}
