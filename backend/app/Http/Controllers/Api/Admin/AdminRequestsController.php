<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\ApiBusinessException;
use App\Http\Controllers\Controller;
use App\Services\Supabase\SupabaseAuthAdminService;
use App\Support\PgArray;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class AdminRequestsController extends Controller
{
    public function __construct(
        private readonly SupabaseAuthAdminService $authAdmin,
    ) {}

    public function trainerRequests(Request $request): JsonResponse
    {
        $type = $request->query('type');
        $status = $request->query('status');

        $query = DB::table('trainer_admin_requests')
            ->select(['id', 'trainer_id', 'request_type', 'category', 'payload', 'status', 'requested_at', 'reviewed_at', 'reviewed_by', 'resolution_note'])
            ->orderByDesc('requested_at');

        if (in_array($type, ['class_permission', 'profile_change'], true)) {
            $query->where('request_type', $type);
        }
        if (in_array($status, ['pending', 'approved', 'rejected'], true)) {
            $query->where('status', $status);
        }

        $rows = $query->get()->map(static function (object $row): array {
            $payload = is_array($row->payload)
                ? $row->payload
                : (is_string($row->payload) ? (json_decode($row->payload, true) ?: []) : []);

            return [
                'id' => (string) $row->id,
                'trainerId' => (string) $row->trainer_id,
                'trainerName' => (string) ($payload['trainerName'] ?? 'PT/Coach'),
                'trainerEmail' => (string) ($payload['trainerEmail'] ?? ''),
                'category' => (string) ($row->category ?? ''),
                'currentSpecialties' => $payload['currentSpecialties'] ?? [],
                'currentProfile' => $payload['currentProfile'] ?? [],
                'proposedProfile' => $payload['proposedProfile'] ?? [],
                'type' => (string) $row->request_type,
                'status' => (string) $row->status,
                'requestedAt' => $row->requested_at,
                'reviewedAt' => $row->reviewed_at,
                'resolutionNote' => (string) ($row->resolution_note ?? ''),
            ];
        })->values();

        return response()->json(['requests' => $rows]);
    }

    public function resolveTrainerRequest(Request $request, string $requestId): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $validated = $request->validate([
            'decision' => ['required', 'in:approved,rejected'],
            'note' => ['nullable', 'string', 'max:500'],
        ]);

        $decision = (string) $validated['decision'];
        $note = trim((string) ($validated['note'] ?? ''));

        $reqRow = DB::table('trainer_admin_requests')
            ->where('id', $requestId)
            ->where('status', 'pending')
            ->first();

        if (! $reqRow) {
            throw new ApiBusinessException('Permintaan sudah diproses atau tidak ditemukan.', 404, 'request_not_found');
        }

        $payload = is_array($reqRow->payload)
            ? $reqRow->payload
            : (is_string($reqRow->payload) ? (json_decode($reqRow->payload, true) ?: []) : []);

        // Jika approved profile_change dan email berubah, perbarui email di Supabase Auth terlebih dahulu.
        if ($decision === 'approved' && (string) $reqRow->request_type === 'profile_change') {
            $proposed = (array) ($payload['proposedProfile'] ?? []);
            $currentTrainer = DB::table('profiles')->where('id', $reqRow->trainer_id)->first();
            if (! $currentTrainer) {
                throw new ApiBusinessException('Akun trainer untuk permintaan ini tidak ditemukan.', 404, 'trainer_not_found');
            }

            $nextEmail = strtolower(trim((string) ($proposed['email'] ?? $currentTrainer->email ?? '')));
            if ($nextEmail !== '' && $nextEmail !== strtolower((string) ($currentTrainer->email ?? ''))) {
                $this->authAdmin->updateUserById((string) $reqRow->trainer_id, [
                    'email' => $nextEmail,
                    'email_confirm' => true,
                ]);
            }
        }

        DB::transaction(function () use ($requestId, $decision, $note, $authUser): void {
            $locked = DB::table('trainer_admin_requests')
                ->where('id', $requestId)
                ->where('status', 'pending')
                ->lockForUpdate()
                ->first();

            if (! $locked) {
                throw new ApiBusinessException('Permintaan sudah diproses atau tidak ditemukan.', 404, 'request_not_found');
            }

            $payload = is_array($locked->payload)
                ? $locked->payload
                : (is_string($locked->payload) ? (json_decode($locked->payload, true) ?: []) : []);

            if ($decision === 'approved' && (string) $locked->request_type === 'class_permission') {
                $trainerProfile = DB::table('trainer_profiles')
                    ->where('user_id', $locked->trainer_id)
                    ->lockForUpdate()
                    ->first();

                if (! $trainerProfile) {
                    throw new ApiBusinessException('Profil Trainer tidak ditemukan.', 404, 'trainer_not_found');
                }

                $allowed = PgArray::parse($trainerProfile->permitted_class_types);
                $category = trim((string) ($locked->category ?? ''));
                if ($category !== '' && ! in_array($category, $allowed, true)) {
                    $allowed[] = $category;
                    sort($allowed, SORT_NATURAL | SORT_FLAG_CASE);
                }

                DB::table('trainer_profiles')
                    ->where('user_id', $locked->trainer_id)
                    ->update([
                        'permitted_class_types' => PgArray::encode($allowed),
                    ]);
            } elseif ($decision === 'approved' && (string) $locked->request_type === 'profile_change') {
                $proposed = (array) ($payload['proposedProfile'] ?? []);
                $profileUpdate = [];
                if (! empty($proposed['name'])) {
                    $profileUpdate['full_name'] = trim((string) $proposed['name']);
                }
                if (! empty($proposed['email'])) {
                    $profileUpdate['email'] = strtolower(trim((string) $proposed['email']));
                }
                if (array_key_exists('phone', $proposed)) {
                    $profileUpdate['phone'] = trim((string) $proposed['phone']) ?: null;
                }
                if ($profileUpdate !== []) {
                    DB::table('profiles')->where('id', $locked->trainer_id)->update($profileUpdate);
                }
                if (array_key_exists('bio', $proposed)) {
                    DB::table('trainer_profiles')
                        ->where('user_id', $locked->trainer_id)
                        ->update(['bio' => trim((string) $proposed['bio']) ?: null]);
                }
            }

            DB::table('trainer_admin_requests')
                ->where('id', $locked->id)
                ->update([
                    'status' => $decision,
                    'reviewed_at' => now()->toIso8601String(),
                    'reviewed_by' => $authUser['id'],
                    'resolution_note' => $note !== '' ? $note : null,
                ]);
        });

        return response()->json(['ok' => true, 'decision' => $decision]);
    }

    public function ptCancellations(): JsonResponse
    {
        $rows = DB::table('pt_bookings')
            ->select([
                'id',
                'member_id',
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
            ->where('status', 'cancellation_requested')
            ->orderByDesc('created_at')
            ->get();

        if ($rows->isEmpty()) {
            return response()->json(['requests' => []]);
        }

        $profileIds = $rows->flatMap(static fn (object $row): array => [$row->member_id, $row->trainer_id])
            ->filter()
            ->unique()
            ->values()
            ->all();

        $namesById = DB::table('profiles')
            ->whereIn('id', $profileIds)
            ->pluck('full_name', 'id');

        $requests = $rows->map(static fn (object $row): array => [
            'id' => (string) $row->id,
            'member_id' => (string) $row->member_id,
            'trainer_id' => (string) $row->trainer_id,
            'booking_date' => (string) $row->booking_date,
            'start_time' => substr((string) $row->start_time, 0, 5),
            'end_time' => substr((string) $row->end_time, 0, 5),
            'activity' => (string) ($row->activity ?: 'Personal Training'),
            'location' => (string) ($row->location ?: 'Area Gym BugarHub'),
            'status' => (string) $row->status,
            'cancellation_reason' => (string) ($row->cancellation_reason ?? ''),
            'pt_credit_charged' => (bool) $row->pt_credit_charged,
            'refund_processed' => (bool) $row->refund_processed,
            'created_at' => $row->created_at,
            'member' => ['full_name' => (string) ($namesById[$row->member_id] ?? 'Member')],
            'trainer' => ['full_name' => (string) ($namesById[$row->trainer_id] ?? 'Trainer')],
        ])->values();

        return response()->json(['requests' => $requests]);
    }

    public function resolvePtCancellation(Request $request, string $bookingId): JsonResponse
    {
        $validated = $request->validate([
            'decision' => ['required', 'in:approve,reject,approved,rejected'],
        ]);

        $approve = in_array($validated['decision'], ['approve', 'approved'], true);

        DB::transaction(function () use ($bookingId, $approve): void {
            $booking = DB::table('pt_bookings')
                ->where('id', $bookingId)
                ->lockForUpdate()
                ->first();

            if (! $booking) {
                throw new ApiBusinessException('Booking Personal Trainer tidak ditemukan.', 404, 'booking_not_found');
            }

            if ((string) $booking->status !== 'cancellation_requested') {
                throw new ApiBusinessException('Booking tidak berada dalam status pengajuan pembatalan.', 422, 'invalid_status');
            }

            if ($approve) {
                $shouldRefund = (bool) $booking->pt_credit_charged && ! (bool) $booking->refund_processed;

                DB::table('pt_bookings')
                    ->where('id', $bookingId)
                    ->update([
                        'status' => 'cancelled',
                        'refund_processed' => $shouldRefund ? true : (bool) $booking->refund_processed,
                    ]);

                if ($shouldRefund) {
                    $entitlement = DB::table('member_entitlements')
                        ->where('member_id', $booking->member_id)
                        ->lockForUpdate()
                        ->first();

                    if ($entitlement) {
                        DB::table('member_entitlements')
                            ->where('member_id', $booking->member_id)
                            ->increment('pt_credits');
                    } else {
                        DB::table('member_entitlements')->insert([
                            'member_id' => $booking->member_id,
                            'pt_credits' => 1,
                        ]);
                    }
                }
            } else {
                DB::table('pt_bookings')
                    ->where('id', $bookingId)
                    ->update([
                        'status' => (string) ($booking->previous_status ?: 'confirmed'),
                        'previous_status' => null,
                        'cancellation_reason' => null,
                    ]);
            }
        });

        return response()->json([
            'message' => $approve
                ? 'Pembatalan booking disetujui dan Token PT dikembalikan.'
                : 'Permintaan pembatalan booking ditolak.',
        ]);
    }
}
