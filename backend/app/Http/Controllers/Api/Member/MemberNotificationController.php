<?php

namespace App\Http\Controllers\Api\Member;

use App\Http\Controllers\Controller;
use App\Services\Membership\MembershipOrderService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class MemberNotificationController extends Controller
{
    private const CACHE_TTL = 20;

    public function __construct(
        private readonly MembershipOrderService $membershipOrders,
    ) {}

    /**
     * Mengembalikan seluruh konteks notifikasi member dalam 1 request tunggal
     * (settings, reservasi kelas, kelas terkait, booking PT, dan status membership).
     */
    public function context(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');
        $memberId = (string) $authUser['id'];

        $loader = function () use ($memberId): array {

        $settingsRow = DB::table('user_settings')
            ->select(['weekly_report', 'class_reminders', 'workout_tips', 'account_alerts'])
            ->where('user_id', $memberId)
            ->first();

        $settings = [
            'weeklyReport' => $settingsRow !== null ? (bool) $settingsRow->weekly_report : MemberSettingsController::DEFAULTS['weeklyReport'],
            'classReminders' => $settingsRow !== null ? (bool) $settingsRow->class_reminders : MemberSettingsController::DEFAULTS['classReminders'],
            'workoutTips' => $settingsRow !== null ? (bool) $settingsRow->workout_tips : MemberSettingsController::DEFAULTS['workoutTips'],
            'accountAlerts' => $settingsRow !== null ? (bool) $settingsRow->account_alerts : MemberSettingsController::DEFAULTS['accountAlerts'],
        ];

        $reservations = DB::table('class_reservations')
            ->select(['id', 'class_id', 'member_id', 'trainer_id', 'status', 'joined_at', 'cancelled_at'])
            ->where('member_id', $memberId)
            ->orderByDesc('joined_at')
            ->get();

        $classIds = $reservations->pluck('class_id')->filter()->unique()->values()->all();
        $classRows = $classIds === []
            ? collect()
            : DB::table('classes')
                ->select(['id', 'title', 'class_type', 'trainer_id', 'class_date', 'start_time', 'end_time', 'location', 'capacity', 'enrolled_count', 'status'])
                ->whereIn('id', $classIds)
                ->where('status', 'published')
                ->get();

        $ptRows = DB::table('pt_bookings')
            ->select(['id', 'trainer_id', 'booking_date', 'start_time', 'end_time', 'activity', 'location', 'status', 'cancellation_reason', 'pt_credit_charged', 'refund_processed', 'created_at'])
            ->where('member_id', $memberId)
            ->orderBy('booking_date')
            ->orderBy('start_time')
            ->get();

        $trainerIds = $classRows->pluck('trainer_id')
            ->merge($ptRows->pluck('trainer_id'))
            ->filter()
            ->unique()
            ->values()
            ->all();

        $trainerNames = $trainerIds === []
            ? collect()
            : DB::table('profiles')->whereIn('id', $trainerIds)->pluck('full_name', 'id');

        $publishedClasses = $classRows->map(static fn (object $row): array => [
            'id' => (string) $row->id,
            'title' => (string) $row->title,
            'category' => (string) $row->class_type,
            'classType' => (string) $row->class_type,
            'trainerId' => (string) $row->trainer_id,
            'trainerName' => (string) ($trainerNames[$row->trainer_id] ?? 'PT/Coach'),
            'date' => (string) $row->class_date,
            'dateISO' => (string) $row->class_date,
            'startTime' => substr((string) ($row->start_time ?? ''), 0, 5),
            'endTime' => substr((string) ($row->end_time ?? ''), 0, 5),
            'room' => (string) ($row->location ?: 'Gym BugarHub'),
            'capacity' => (int) $row->capacity,
            'enrolledCount' => (int) $row->enrolled_count,
            'status' => (string) $row->status,
        ])->values();

        $ptBookings = $ptRows->map(static fn (object $booking): array => [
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
            'refundProcessed' => (bool) $booking->refund_processed,
            'createdAt' => $booking->created_at,
        ])->values();

        $membershipData = $this->membershipOrders->getMemberMembershipData($memberId);

        return [
            'userId' => $memberId,
            'settings' => $settings,
            'reservations' => $reservations->values(),
            'publishedClasses' => $publishedClasses,
            'ptBookings' => $ptBookings,
            'membershipData' => $membershipData,
        ];
        };

        $payload = app()->runningUnitTests()
            ? $loader()
            : Cache::remember("member:notifications_context:{$memberId}", self::CACHE_TTL, $loader);

        return response()->json($payload);
    }
}
