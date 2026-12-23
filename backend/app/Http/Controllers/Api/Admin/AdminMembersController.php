<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Services\Auth\ProfileRepository;
use App\Services\Supabase\SupabaseAuthAdminService;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class AdminMembersController extends Controller
{
    public function __construct(
        private readonly SupabaseAuthAdminService $authAdmin,
    ) {}

    public function index(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'search' => ['nullable', 'string', 'max:120'],
            'status' => ['nullable', 'in:active,inactive,suspended'],
            'page' => ['nullable', 'integer', 'min:1'],
            'per_page' => ['nullable', 'integer', 'min:1', 'max:100'],
        ]);

        $query = DB::table('profiles')
            ->select(['id', 'full_name', 'email', 'phone', 'status', 'created_at'])
            ->where('role', 'member');

        if (! empty($validated['status'])) {
            $query->where('status', $validated['status']);
        }

        if (! empty($validated['search'])) {
            $needle = '%'.mb_strtolower(trim($validated['search'])).'%';
            $query->where(function ($sub) use ($needle): void {
                $sub->whereRaw('LOWER(COALESCE(full_name, \'\')) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(COALESCE(email, \'\')) LIKE ?', [$needle])
                    ->orWhereRaw('LOWER(COALESCE(phone, \'\')) LIKE ?', [$needle]);
            });
        }

        $total = (clone $query)->count();
        $isPaginated = array_key_exists('page', $validated) || array_key_exists('per_page', $validated);
        $page = $isPaginated ? (int) ($validated['page'] ?? 1) : 1;
        $perPage = $isPaginated ? (int) ($validated['per_page'] ?? 15) : max(1, $total);

        $query->orderBy('full_name');
        if ($isPaginated) {
            $query->forPage($page, $perPage);
        }

        $profiles = $query->get();

        $meta = [
            'current_page' => $page,
            'per_page' => $isPaginated ? $perPage : $total,
            'total' => $total,
            'last_page' => $total === 0 ? 1 : (int) ceil($total / max(1, $perPage)),
        ];

        if ($profiles->isEmpty()) {
            return response()->json([
                'members' => [],
                'meta' => $meta,
            ]);
        }

        $memberIds = $profiles->pluck('id')->all();
        $memberships = DB::table('membership_accounts')
            ->select(['id', 'member_id', 'plan_id', 'plan_name', 'status', 'started_at', 'expires_at', 'created_at'])
            ->whereIn('member_id', $memberIds)
            ->orderByDesc('created_at')
            ->get()
            ->groupBy('member_id');

        $entitlements = DB::table('member_entitlements')
            ->whereIn('member_id', $memberIds)
            ->pluck('pt_credits', 'member_id');

        $now = CarbonImmutable::now();

        $members = $profiles->map(function (object $profile) use ($memberships, $entitlements, $now): array {
            $records = $memberships->get($profile->id, collect());
            $active = $records->first(fn (object $record): bool => $this->mapMembershipStatus($record, $now) === 'Aktif');
            $membership = $active ?? $records->first();

            return [
                'id' => (string) $profile->id,
                'name' => (string) ($profile->full_name ?: 'Member BugarHub'),
                'email' => (string) ($profile->email ?? ''),
                'phone' => (string) ($profile->phone ?? ''),
                'accountStatus' => (string) $profile->status,
                'membershipType' => (string) ($membership->plan_name ?? 'Belum ada membership'),
                'membershipStatus' => $this->mapMembershipStatus($membership, $now),
                'membershipStartedAt' => $membership->started_at ?? null,
                'membershipExpiresAt' => $membership->expires_at ?? null,
                'ptCredits' => (int) ($entitlements[$profile->id] ?? 0),
                'createdAt' => $profile->created_at,
            ];
        })->values();

        return response()->json([
            'members' => $members,
            'meta' => $meta,
        ]);
    }

    public function updateStatus(Request $request, string $memberId): JsonResponse
    {
        $validated = $request->validate([
            'status' => ['required', 'in:active,inactive,suspended'],
        ]);

        $member = DB::table('profiles')
            ->where('id', $memberId)
            ->where('role', 'member')
            ->first();

        if (! $member) {
            return response()->json(['message' => 'Akun Member tidak ditemukan.'], 404);
        }

        $status = (string) $validated['status'];

        if (filled(config('services.supabase.service_role_key'))) {
            $this->authAdmin->updateUserById($memberId, [
                'ban_duration' => $status === 'active' ? 'none' : '876000h',
            ]);
        }

        DB::table('profiles')
            ->where('id', $memberId)
            ->where('role', 'member')
            ->update(['status' => $status]);

        ProfileRepository::forgetCache($memberId);

        return response()->json([
            'message' => 'Status akun Member berhasil diperbarui.',
            'memberId' => $memberId,
            'status' => $status,
        ]);
    }

    private function mapMembershipStatus(?object $record, CarbonImmutable $now): string
    {
        if (! $record) {
            return 'Belum Berlangganan';
        }

        $startsAt = ! empty($record->started_at) ? CarbonImmutable::parse((string) $record->started_at) : null;
        $expiresAt = ! empty($record->expires_at) ? CarbonImmutable::parse((string) $record->expires_at) : null;

        if (
            (string) $record->status === 'active'
            && $startsAt !== null
            && $startsAt->lessThanOrEqualTo($now)
            && $expiresAt !== null
            && $expiresAt->greaterThan($now)
        ) {
            return 'Aktif';
        }

        if ((string) $record->status === 'expired' || ($expiresAt !== null && $expiresAt->lessThanOrEqualTo($now))) {
            return 'Berakhir';
        }

        if ($startsAt !== null && $startsAt->greaterThan($now)) {
            return 'Akan Datang';
        }

        if ((string) $record->status === 'inactive') {
            return 'Nonaktif';
        }

        return 'Belum Berlangganan';
    }
}
