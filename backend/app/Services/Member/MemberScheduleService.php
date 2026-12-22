<?php

namespace App\Services\Member;

use App\Exceptions\ApiBusinessException;
use App\Services\Membership\MembershipOrderService;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class MemberScheduleService
{
    private const GYM_TIMEZONE = 'Asia/Makassar';

    /**
     * Memeriksa apakah member memiliki membership aktif pada waktu sekarang.
     */
    public function hasActiveMembership(string $memberId): bool
    {
        $nowIso = now()->toIso8601String();

        return DB::table('membership_accounts')
            ->where('member_id', $memberId)
            ->where('status', 'active')
            ->whereNotNull('started_at')
            ->where('started_at', '<=', $nowIso)
            ->whereNotNull('expires_at')
            ->where('expires_at', '>', $nowIso)
            ->exists();
    }

    /**
     * Mendaftarkan member ke kelas secara atomik (validasi membership, waktu, kuota, duplikat).
     *
     * @return array<string, mixed>
     */
    public function bookClass(string $memberId, string $classId): array
    {
        if (! $this->hasActiveMembership($memberId)) {
            throw new ApiBusinessException(
                'Membership aktif diperlukan untuk melakukan reservasi kelas.',
                403,
                'membership_required'
            );
        }

        return DB::transaction(function () use ($memberId, $classId): array {
            $classRow = DB::table('classes')
                ->where('id', $classId)
                ->where('status', 'published')
                ->lockForUpdate()
                ->first();

            if (! $classRow) {
                throw new ApiBusinessException(
                    'Kelas tidak ditemukan atau belum dipublikasikan.',
                    404,
                    'class_not_found'
                );
            }

            $classStart = $this->parseGymDateTime((string) $classRow->class_date, (string) $classRow->start_time);
            $gymNow = CarbonImmutable::now(self::GYM_TIMEZONE);

            if ($classStart->lessThanOrEqualTo($gymNow)) {
                throw new ApiBusinessException(
                    'Kelas yang sudah dimulai atau lewat tidak dapat dipesan.',
                    422,
                    'class_in_past'
                );
            }

            $existingJoined = DB::table('class_reservations')
                ->where('class_id', $classId)
                ->where('member_id', $memberId)
                ->where('status', 'joined')
                ->first();

            if ($existingJoined) {
                throw new ApiBusinessException(
                    'Kamu sudah terdaftar pada kelas ini.',
                    409,
                    'already_joined'
                );
            }

            if ((int) $classRow->enrolled_count >= (int) $classRow->capacity) {
                throw new ApiBusinessException(
                    'Kapasitas kelas sudah penuh.',
                    409,
                    'class_full'
                );
            }

            $updated = DB::table('classes')
                ->where('id', $classId)
                ->where('status', 'published')
                ->whereColumn('enrolled_count', '<', 'capacity')
                ->increment('enrolled_count');

            if ($updated === 0) {
                throw new ApiBusinessException(
                    'Kapasitas kelas sudah penuh.',
                    409,
                    'class_full'
                );
            }

            $reservationId = (string) Str::uuid();
            $joinedAt = now()->toIso8601String();

            DB::table('class_reservations')->insert([
                'id' => $reservationId,
                'class_id' => $classId,
                'member_id' => $memberId,
                'trainer_id' => $classRow->trainer_id,
                'status' => 'joined',
                'joined_at' => $joinedAt,
            ]);

            MembershipOrderService::forgetMemberCache($memberId);

            return [
                'id' => $reservationId,
                'class_id' => $classId,
                'member_id' => $memberId,
                'trainer_id' => (string) $classRow->trainer_id,
                'status' => 'joined',
                'joined_at' => $joinedAt,
            ];
        });
    }

    /**
     * Membatalkan reservasi kelas member secara atomik dan mengembalikan kuota kelas.
     */
    public function cancelClassReservation(string $memberId, string $reservationId, bool $isAdmin = false): void
    {
        DB::transaction(function () use ($memberId, $reservationId, $isAdmin): void {
            $reservation = DB::table('class_reservations')
                ->where('id', $reservationId)
                ->lockForUpdate()
                ->first();

            if (! $reservation) {
                throw new ApiBusinessException(
                    'Reservasi kelas tidak ditemukan.',
                    404,
                    'reservation_not_found'
                );
            }

            if ((string) $reservation->member_id !== $memberId && ! $isAdmin) {
                throw new ApiBusinessException(
                    'Kamu tidak memiliki akses untuk membatalkan reservasi ini.',
                    403,
                    'forbidden'
                );
            }

            if ((string) $reservation->status === 'cancelled') {
                return;
            }

            DB::table('class_reservations')
                ->where('id', $reservationId)
                ->update([
                    'status' => 'cancelled',
                    'cancelled_at' => now()->toIso8601String(),
                ]);

            $classRow = DB::table('classes')
                ->where('id', $reservation->class_id)
                ->lockForUpdate()
                ->first();

            if ($classRow) {
                $nextCount = max(0, ((int) $classRow->enrolled_count) - 1);
                DB::table('classes')
                    ->where('id', $reservation->class_id)
                    ->update(['enrolled_count' => $nextCount]);
            }

            MembershipOrderService::forgetMemberCache((string) $reservation->member_id);
        });
    }

    /**
     * Membuat booking Personal Trainer secara atomik (validasi membership, slot bentrok, potong 1 PT credit).
     *
     * @param  array{trainer_id: string, booking_date: string, start_time: string, end_time: string, activity?: ?string, location?: ?string, note?: ?string}  $input
     * @return array<string, mixed>
     */
    public function createPtBooking(string $memberId, array $input): array
    {
        if (! $this->hasActiveMembership($memberId)) {
            throw new ApiBusinessException(
                'Membership aktif diperlukan untuk booking Personal Trainer.',
                403,
                'membership_required'
            );
        }

        $startTime = substr($input['start_time'], 0, 5);
        $endTime = substr($input['end_time'], 0, 5);

        if ($endTime <= $startTime) {
            throw new ApiBusinessException(
                'Tanggal atau rentang waktu booking tidak valid.',
                422,
                'invalid_time_range'
            );
        }

        $slotStart = $this->parseGymDateTime($input['booking_date'], $startTime);
        $gymNow = CarbonImmutable::now(self::GYM_TIMEZONE);

        if ($slotStart->lessThanOrEqualTo($gymNow)) {
            throw new ApiBusinessException(
                'Jadwal booking harus berada di waktu mendatang.',
                422,
                'slot_in_past'
            );
        }

        $trainerActive = DB::table('trainer_profiles as tp')
            ->join('profiles as p', 'p.id', '=', 'tp.user_id')
            ->where('tp.user_id', $input['trainer_id'])
            ->where('tp.status', 'active')
            ->where('p.role', 'trainer')
            ->where('p.status', 'active')
            ->exists();

        if (! $trainerActive) {
            throw new ApiBusinessException(
                'Trainer tidak ditemukan atau sedang tidak aktif.',
                404,
                'trainer_not_found'
            );
        }

        return DB::transaction(function () use ($memberId, $input, $startTime, $endTime): array {
            $conflictingSlot = DB::table('pt_bookings')
                ->where('trainer_id', $input['trainer_id'])
                ->where('booking_date', $input['booking_date'])
                ->whereIn('status', ['confirmed', 'cancellation_requested'])
                ->where('start_time', '<', "{$endTime}:00")
                ->where('end_time', '>', "{$startTime}:00")
                ->lockForUpdate()
                ->exists();

            if ($conflictingSlot) {
                throw new ApiBusinessException(
                    'Slot waktu trainer tersebut sudah terisi. Pilih slot lain.',
                    409,
                    'slot_conflict'
                );
            }

            $entitlement = DB::table('member_entitlements')
                ->where('member_id', $memberId)
                ->lockForUpdate()
                ->first();

            if (! $entitlement || (int) $entitlement->pt_credits <= 0) {
                throw new ApiBusinessException(
                    'Token Personal Trainer tidak mencukupi.',
                    422,
                    'insufficient_pt_credits'
                );
            }

            DB::table('member_entitlements')
                ->where('member_id', $memberId)
                ->where('pt_credits', '>', 0)
                ->decrement('pt_credits');

            $bookingId = (string) Str::uuid();
            $createdAt = now()->toIso8601String();

            DB::table('pt_bookings')->insert([
                'id' => $bookingId,
                'member_id' => $memberId,
                'trainer_id' => $input['trainer_id'],
                'booking_date' => $input['booking_date'],
                'start_time' => "{$startTime}:00",
                'end_time' => "{$endTime}:00",
                'activity' => $input['activity'] ?? 'Personal Training',
                'location' => $input['location'] ?? 'Area Gym BugarHub',
                'note' => $input['note'] ?? null,
                'status' => 'confirmed',
                'pt_credit_charged' => true,
                'refund_processed' => false,
                'created_at' => $createdAt,
            ]);

            MembershipOrderService::forgetMemberCache($memberId);

            return [
                'id' => $bookingId,
                'trainerId' => $input['trainer_id'],
                'date' => $input['booking_date'],
                'startTime' => $startTime,
                'endTime' => $endTime,
                'status' => 'confirmed',
                'createdAt' => $createdAt,
            ];
        });
    }

    /**
     * Mengajukan pembatalan booking Personal Trainer (menunggu approval Admin).
     */
    public function requestPtBookingCancellation(string $memberId, string $bookingId, string $reason): void
    {
        $normalizedReason = trim($reason);
        if (mb_strlen($normalizedReason) < 3) {
            throw new ApiBusinessException(
                'Alasan pembatalan minimal 3 karakter.',
                422,
                'reason_too_short'
            );
        }

        DB::transaction(function () use ($memberId, $bookingId, $normalizedReason): void {
            $booking = DB::table('pt_bookings')
                ->where('id', $bookingId)
                ->lockForUpdate()
                ->first();

            if (! $booking) {
                throw new ApiBusinessException(
                    'Booking Personal Trainer tidak ditemukan.',
                    404,
                    'booking_not_found'
                );
            }

            if ((string) $booking->member_id !== $memberId) {
                throw new ApiBusinessException(
                    'Kamu tidak memiliki akses untuk mengajukan pembatalan ini.',
                    403,
                    'forbidden'
                );
            }

            if ((string) $booking->status === 'cancellation_requested') {
                return;
            }

            if ((string) $booking->status !== 'confirmed') {
                throw new ApiBusinessException(
                    'Hanya booking terkonfirmasi yang dapat diajukan pembatalannya.',
                    422,
                    'invalid_booking_status'
                );
            }

            DB::table('pt_bookings')
                ->where('id', $bookingId)
                ->update([
                    'previous_status' => $booking->status,
                    'status' => 'cancellation_requested',
                    'cancellation_reason' => $normalizedReason,
                ]);

            MembershipOrderService::forgetMemberCache($memberId);
        });
    }

    private function parseGymDateTime(string $dateIso, string $timeValue): CarbonImmutable
    {
        $hhmm = substr($timeValue, 0, 5);

        return CarbonImmutable::createFromFormat('Y-m-d H:i', "{$dateIso} {$hhmm}", self::GYM_TIMEZONE);
    }
}
