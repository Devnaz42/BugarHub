<?php

namespace App\Http\Controllers\Api\Member;

use App\Http\Controllers\Controller;
use App\Services\Member\MemberScheduleService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class MemberPtBookingController extends Controller
{
    public function __construct(
        private readonly MemberScheduleService $scheduleService,
    ) {}

    public function trainers(): JsonResponse
    {
        $rows = DB::table('profiles as p')
            ->join('trainer_profiles as tp', 'tp.user_id', '=', 'p.id')
            ->select([
                'p.id as trainer_id',
                'p.full_name',
                'p.avatar_url as profile_avatar_url',
                'tp.avatar_url as trainer_avatar_url',
                'tp.bio',
                'tp.experience_years',
                'tp.specializations',
                'tp.rating',
                'tp.permitted_class_types',
            ])
            ->where('p.role', 'trainer')
            ->where('p.status', 'active')
            ->where('tp.status', 'active')
            ->orderBy('p.full_name')
            ->get();

        $trainers = $rows->map(function (object $row): array {
            $specializations = $this->normalizeTextArray($row->specializations);
            $permittedClassTypes = $this->normalizeTextArray($row->permitted_class_types);

            return [
                'id' => (string) $row->trainer_id,
                'name' => (string) $row->full_name,
                'focus' => $specializations !== [] ? implode(' · ', $specializations) : 'Personal Training',
                'rating' => $row->rating !== null ? (float) $row->rating : null,
                'experienceYears' => (int) ($row->experience_years ?? 0),
                'image' => $row->trainer_avatar_url ?: ($row->profile_avatar_url ?: null),
                'bio' => (string) ($row->bio ?: 'Trainer BugarHub.'),
                'specializations' => $specializations,
                'permittedClassTypes' => $permittedClassTypes,
            ];
        })->values();

        return response()->json([
            'trainers' => $trainers,
        ]);
    }

    public function bookedSlots(Request $request, string $trainerId): JsonResponse
    {
        $validated = $request->validate([
            'date' => ['required', 'date_format:Y-m-d'],
        ]);

        $trainerExists = DB::table('trainer_profiles as tp')
            ->join('profiles as p', 'p.id', '=', 'tp.user_id')
            ->where('tp.user_id', $trainerId)
            ->where('tp.status', 'active')
            ->where('p.role', 'trainer')
            ->where('p.status', 'active')
            ->exists();

        if (! $trainerExists) {
            return response()->json([
                'message' => 'Trainer tidak ditemukan atau sedang tidak aktif.',
            ], 404);
        }

        $slots = DB::table('pt_bookings')
            ->select(['start_time', 'end_time'])
            ->where('trainer_id', $trainerId)
            ->where('booking_date', $validated['date'])
            ->whereIn('status', ['confirmed', 'cancellation_requested'])
            ->orderBy('start_time')
            ->get()
            ->map(static fn (object $row): array => [
                'start_time' => substr((string) $row->start_time, 0, 5),
                'end_time' => substr((string) $row->end_time, 0, 5),
            ])
            ->values();

        return response()->json([
            'booked_slots' => $slots,
        ]);
    }

    public function index(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $rows = DB::table('pt_bookings')
            ->select([
                'id',
                'trainer_id',
                'booking_date',
                'start_time',
                'end_time',
                'activity',
                'location',
                'status',
                'cancellation_reason',
                'pt_credit_charged',
                'refund_processed',
                'created_at',
            ])
            ->where('member_id', $authUser['id'])
            ->orderBy('booking_date')
            ->orderBy('start_time')
            ->get();

        $trainerIds = $rows->pluck('trainer_id')->filter()->unique()->values()->all();
        $trainerNames = $trainerIds === []
            ? collect()
            : DB::table('profiles')
                ->whereIn('id', $trainerIds)
                ->pluck('full_name', 'id');

        $bookings = $rows->map(static fn (object $booking): array => [
            'id' => (string) $booking->id,
            'trainerId' => (string) $booking->trainer_id,
            'trainerName' => (string) ($trainerNames[$booking->trainer_id] ?? 'PT/Coach'),
            'type' => (string) ($booking->activity ?: 'Personal Training'),
            'room' => (string) ($booking->location ?: 'Area Gym BugarHub'),
            'date' => (string) $booking->booking_date,
            'startTime' => substr((string) $booking->start_time, 0, 5),
            'endTime' => substr((string) $booking->end_time, 0, 5),
            'status' => (string) $booking->status,
            'cancellationReason' => (string) ($booking->cancellation_reason ?? ''),
            'ptCreditCharged' => (bool) $booking->pt_credit_charged,
            'ptCreditRefunded' => (bool) $booking->refund_processed,
            'refundProcessed' => (bool) $booking->refund_processed,
            'createdAt' => $booking->created_at,
        ])->values();

        return response()->json([
            'bookings' => $bookings,
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $validated = $request->validate([
            'trainer_id' => ['required', 'string'],
            'booking_date' => ['required', 'date_format:Y-m-d'],
            'start_time' => ['required', 'regex:/^\d{2}:\d{2}(:\d{2})?$/'],
            'end_time' => ['required', 'regex:/^\d{2}:\d{2}(:\d{2})?$/'],
            'activity' => ['nullable', 'string', 'max:120'],
            'location' => ['nullable', 'string', 'max:120'],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $booking = $this->scheduleService->createPtBooking((string) $authUser['id'], $validated);

        return response()->json([
            'message' => 'Booking Personal Trainer berhasil dikonfirmasi.',
            'booking' => $booking,
        ], 201);
    }

    public function requestCancellation(Request $request, string $bookingId): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $validated = $request->validate([
            'reason' => ['required', 'string', 'min:3', 'max:500'],
        ]);

        $this->scheduleService->requestPtBookingCancellation(
            (string) $authUser['id'],
            $bookingId,
            $validated['reason']
        );

        return response()->json([
            'message' => 'Permintaan pembatalan booking berhasil diajukan.',
        ]);
    }

    /**
     * @return array<int, string>
     */
    private function normalizeTextArray(mixed $value): array
    {
        if (is_array($value)) {
            return array_values(array_map('strval', $value));
        }

        if (! is_string($value) || trim($value) === '') {
            return [];
        }

        $trimmed = trim($value);

        if (str_starts_with($trimmed, '[')) {
            $decoded = json_decode($trimmed, true);

            return is_array($decoded) ? array_values(array_map('strval', $decoded)) : [];
        }

        if (str_starts_with($trimmed, '{') && str_ends_with($trimmed, '}')) {
            $inner = substr($trimmed, 1, -1);
            if ($inner === '') {
                return [];
            }

            return array_values(array_map(
                static fn (string $item): string => trim($item, " \t\n\r\0\x0B\""),
                str_getcsv($inner, ',', '"', '\\')
            ));
        }

        return [$trimmed];
    }
}
