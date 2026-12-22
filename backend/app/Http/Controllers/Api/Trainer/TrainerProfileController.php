<?php

namespace App\Http\Controllers\Api\Trainer;

use App\Exceptions\ApiBusinessException;
use App\Http\Controllers\Controller;
use App\Services\Supabase\SupabaseStorageService;
use App\Support\PgArray;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class TrainerProfileController extends Controller
{
    public function __construct(
        private readonly SupabaseStorageService $storage,
    ) {}

    public function show(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');
        $userId = (string) $authUser['id'];

        $profile = DB::table('profiles')
            ->select(['id', 'full_name', 'email', 'phone', 'avatar_url', 'status'])
            ->where('id', $userId)
            ->first();

        $trainer = DB::table('trainer_profiles')
            ->select(['bio', 'experience_years', 'specializations', 'permitted_class_types', 'avatar_url', 'status'])
            ->where('user_id', $userId)
            ->first();

        if (! $profile || ! $trainer) {
            return response()->json(['message' => 'Profil trainer belum tersedia di database.'], 404);
        }

        return response()->json([
            'profile' => [
                'id' => $userId,
                'name' => (string) ($profile->full_name ?? ''),
                'email' => (string) ($profile->email ?? ''),
                'phone' => (string) ($profile->phone ?? ''),
                'avatar' => (string) ($trainer->avatar_url ?: ($profile->avatar_url ?? '')),
                'bio' => (string) ($trainer->bio ?? ''),
                'experience' => (int) ($trainer->experience_years ?? 0),
                'specialties' => PgArray::parse($trainer->specializations),
                'permittedClassTypes' => PgArray::parse($trainer->permitted_class_types),
                'status' => (string) $profile->status,
                'trainerStatus' => (string) $trainer->status,
            ],
        ]);
    }

    public function permissions(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');
        $userId = (string) $authUser['id'];

        $trainer = DB::table('trainer_profiles')
            ->select(['user_id', 'permitted_class_types', 'specializations', 'status'])
            ->where('user_id', $userId)
            ->first();

        if (! $trainer || (string) $trainer->status !== 'active') {
            return response()->json(['message' => 'Profil Trainer tidak ditemukan atau tidak aktif.'], 404);
        }

        return response()->json([
            'trainerId' => (string) $trainer->user_id,
            'permittedClassTypes' => PgArray::parse($trainer->permitted_class_types),
            'specializations' => PgArray::parse($trainer->specializations),
        ]);
    }

    public function uploadAvatar(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');
        $userId = (string) $authUser['id'];

        $validated = $request->validate([
            'avatar' => ['required', 'file', 'mimes:jpg,jpeg,png,webp', 'max:1024'],
        ]);

        $prevProfileAvatar = (string) DB::table('profiles')->where('id', $userId)->value('avatar_url');
        $prevTrainerAvatar = (string) DB::table('trainer_profiles')->where('user_id', $userId)->value('avatar_url');

        $newUrl = $this->storage->uploadAvatar($userId, $validated['avatar']);

        DB::transaction(function () use ($userId, $newUrl): void {
            DB::table('profiles')->where('id', $userId)->update(['avatar_url' => $newUrl]);
            DB::table('trainer_profiles')->where('user_id', $userId)->update(['avatar_url' => $newUrl]);
        });

        foreach (array_unique(array_filter([$prevProfileAvatar, $prevTrainerAvatar])) as $oldUrl) {
            if ($oldUrl !== $newUrl) {
                $this->storage->removeByPublicUrl($oldUrl);
            }
        }

        return response()->json([
            'message' => 'Foto profil trainer berhasil diperbarui.',
            'avatarUrl' => $newUrl,
        ]);
    }

    public function listRequests(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');
        $type = $request->query('type');

        $query = DB::table('trainer_admin_requests')
            ->select(['id', 'trainer_id', 'request_type', 'category', 'payload', 'status', 'requested_at', 'reviewed_at', 'reviewed_by', 'resolution_note'])
            ->where('trainer_id', $authUser['id'])
            ->orderByDesc('requested_at');

        if (in_array($type, ['class_permission', 'profile_change'], true)) {
            $query->where('request_type', $type);
        }

        $requests = $query->get()->map(fn (object $row): array => $this->mapAdminRequest($row))->values();

        return response()->json(['requests' => $requests]);
    }

    public function requestClassPermission(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');
        $trainerId = (string) $authUser['id'];

        $validated = $request->validate([
            'category' => ['required', 'string', 'min:2', 'max:80'],
        ]);

        $category = trim($validated['category']);

        $trainer = DB::table('trainer_profiles')->where('user_id', $trainerId)->first();
        $allowed = PgArray::parse($trainer?->permitted_class_types);
        $specialties = PgArray::parse($trainer?->specializations);

        foreach ($allowed as $item) {
            if (strtolower($item) === strtolower($category)) {
                throw new ApiBusinessException('Kategori kelas tersebut sudah diizinkan untuk akunmu.', 422, 'already_allowed');
            }
        }

        $pendingExists = DB::table('trainer_admin_requests')
            ->where('trainer_id', $trainerId)
            ->where('request_type', 'class_permission')
            ->where('status', 'pending')
            ->whereRaw('LOWER(category) = ?', [strtolower($category)])
            ->exists();

        if ($pendingExists) {
            throw new ApiBusinessException('Permintaan izin untuk kategori kelas ini masih menunggu persetujuan Admin.', 409, 'already_pending');
        }

        $id = (string) Str::uuid();
        $now = now()->toIso8601String();
        $payload = [
            'trainerName' => (string) ($authUser['full_name'] ?? 'PT/Coach'),
            'trainerEmail' => (string) ($authUser['email'] ?? ''),
            'currentSpecialties' => $specialties,
        ];

        DB::table('trainer_admin_requests')->insert([
            'id' => $id,
            'trainer_id' => $trainerId,
            'request_type' => 'class_permission',
            'category' => $category,
            'payload' => json_encode($payload, JSON_UNESCAPED_UNICODE),
            'status' => 'pending',
            'requested_at' => $now,
        ]);

        $row = DB::table('trainer_admin_requests')->where('id', $id)->first();

        return response()->json([
            'ok' => true,
            'request' => $this->mapAdminRequest($row),
        ], 201);
    }

    public function requestProfileChange(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');
        $trainerId = (string) $authUser['id'];

        // Foto profil disimpan langsung lewat upload avatar. Foto lama bisa berupa Base64 (data:...)
        // atau URL panjang; nilai seperti itu tidak boleh menggagalkan pengajuan (422).
        // Dalam kasus tersebut avatar dianggap tidak diubah dan foto yang berlaku tetap dipakai.
        $incomingAvatar = $request->input('avatar');
        if (! is_string($incomingAvatar)
            || trim($incomingAvatar) === ''
            || str_starts_with(strtolower(trim($incomingAvatar)), 'data:')
            || mb_strlen(trim($incomingAvatar)) > 500) {
            $request->merge(['avatar' => null]);
        }

        $validated = $request->validate([
            'name' => ['required', 'string', 'min:1', 'max:120'],
            'email' => ['required', 'email', 'max:190'],
            'phone' => ['nullable', 'string', 'max:32'],
            'bio' => ['nullable', 'string', 'max:1000'],
            'avatar' => ['nullable', 'string', 'max:500'],
        ]);

        $pendingExists = DB::table('trainer_admin_requests')
            ->where('trainer_id', $trainerId)
            ->where('request_type', 'profile_change')
            ->where('status', 'pending')
            ->exists();

        if ($pendingExists) {
            throw new ApiBusinessException('Masih ada permintaan perubahan profil yang menunggu persetujuan Admin.', 409, 'already_pending');
        }

        $trainerDetail = DB::table('trainer_profiles')->where('user_id', $trainerId)->first();
        $effectiveAvatar = (string) (($trainerDetail->avatar_url ?? '') ?: ($authUser['avatar_url'] ?? ''));
        $id = (string) Str::uuid();
        $now = now()->toIso8601String();

        $payload = [
            'trainerName' => (string) ($authUser['full_name'] ?? 'PT/Coach'),
            'trainerEmail' => (string) ($authUser['email'] ?? ''),
            'currentProfile' => [
                'name' => (string) ($authUser['full_name'] ?? ''),
                'email' => (string) ($authUser['email'] ?? ''),
                'phone' => (string) ($authUser['phone'] ?? ''),
                'bio' => (string) ($trainerDetail->bio ?? ''),
                'avatar' => (string) ($trainerDetail->avatar_url ?: ($authUser['avatar_url'] ?? '')),
            ],
            'proposedProfile' => [
                'name' => trim($validated['name']),
                'email' => strtolower(trim($validated['email'])),
                'phone' => trim((string) ($validated['phone'] ?? '')),
                'bio' => trim((string) ($validated['bio'] ?? '')),
                'avatar' => (string) (($validated['avatar'] ?? '') ?: $effectiveAvatar),
            ],
        ];

        DB::table('trainer_admin_requests')->insert([
            'id' => $id,
            'trainer_id' => $trainerId,
            'request_type' => 'profile_change',
            'category' => null,
            'payload' => json_encode($payload, JSON_UNESCAPED_UNICODE),
            'status' => 'pending',
            'requested_at' => $now,
        ]);

        $row = DB::table('trainer_admin_requests')->where('id', $id)->first();

        return response()->json([
            'ok' => true,
            'request' => $this->mapAdminRequest($row),
        ], 201);
    }

    /**
     * @return array<string, mixed>
     */
    private function mapAdminRequest(object $row): array
    {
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
    }
}
