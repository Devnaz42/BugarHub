<?php

namespace App\Http\Controllers\Api\Admin;

use App\Exceptions\ApiBusinessException;
use App\Http\Controllers\Controller;
use App\Services\Auth\ProfileRepository;
use App\Services\Supabase\SupabaseAuthAdminService;
use App\Services\Supabase\SupabaseStorageService;
use App\Support\PgArray;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Throwable;

class AdminTrainersController extends Controller
{
    public function __construct(
        private readonly SupabaseAuthAdminService $authAdmin,
        private readonly SupabaseStorageService $storage,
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
            ->select(['id', 'full_name', 'email', 'phone', 'avatar_url', 'status', 'created_at'])
            ->where('role', 'trainer');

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

        $details = DB::table('trainer_profiles')
            ->select(['user_id', 'bio', 'experience_years', 'specializations', 'permitted_class_types', 'rating', 'avatar_url', 'status'])
            ->get()
            ->keyBy('user_id');

        $classes = DB::table('classes')
            ->select(['id', 'trainer_id', 'title', 'class_type', 'class_date', 'start_time', 'end_time', 'location', 'status'])
            ->where('status', '!=', 'cancelled')
            ->orderBy('class_date')
            ->orderBy('start_time')
            ->get();

        $bookings = DB::table('pt_bookings')
            ->select(['id', 'trainer_id', 'activity', 'booking_date', 'start_time', 'end_time', 'location', 'status'])
            ->where('status', '!=', 'cancelled')
            ->orderBy('booking_date')
            ->orderBy('start_time')
            ->get();

        $byTrainer = [];
        foreach ($classes as $row) {
            $byTrainer[(string) $row->trainer_id][] = [
                'id' => "class-{$row->id}",
                'trainerId' => (string) $row->trainer_id,
                'title' => (string) ($row->title ?: ($row->class_type ?: 'Kelas')),
                'type' => 'Kelas',
                'date' => (string) $row->class_date,
                'startTime' => substr((string) $row->start_time, 0, 5),
                'endTime' => substr((string) $row->end_time, 0, 5),
                'location' => (string) ($row->location ?: 'Gym BugarHub'),
                'status' => (string) $row->status,
            ];
        }
        foreach ($bookings as $row) {
            $byTrainer[(string) $row->trainer_id][] = [
                'id' => "pt-{$row->id}",
                'trainerId' => (string) $row->trainer_id,
                'title' => (string) ($row->activity ?: 'Personal Training'),
                'type' => 'Personal Training',
                'date' => (string) $row->booking_date,
                'startTime' => substr((string) $row->start_time, 0, 5),
                'endTime' => substr((string) $row->end_time, 0, 5),
                'location' => (string) ($row->location ?: 'Gym BugarHub'),
                'status' => (string) $row->status,
            ];
        }

        $today = CarbonImmutable::now('Asia/Makassar')->format('Y-m-d');

        $trainers = $profiles->map(function (object $profile) use ($details, $byTrainer, $today): array {
            $detail = $details->get($profile->id);
            $events = $byTrainer[(string) $profile->id] ?? [];
            usort($events, static fn (array $a, array $b): int => strcmp("{$a['date']}T{$a['startTime']}", "{$b['date']}T{$b['startTime']}"));

            $upcoming = null;
            foreach ($events as $event) {
                if ($event['date'] >= $today) {
                    $upcoming = $event;
                    break;
                }
            }

            $specializations = PgArray::parse($detail?->specializations);
            $permitted = PgArray::parse($detail?->permitted_class_types);
            $profileStatus = (string) ($profile->status ?? 'inactive');
            $trainerStatus = (string) ($detail->status ?? 'inactive');

            $displayStatus = ($profileStatus === 'active' && $trainerStatus === 'active')
                ? 'Aktif'
                : (($profileStatus === 'suspended' || $trainerStatus === 'suspended') ? 'Ditangguhkan' : 'Tidak aktif');

            return [
                'id' => (string) $profile->id,
                'name' => (string) ($profile->full_name ?: 'Trainer'),
                'email' => (string) ($profile->email ?? ''),
                'phone' => (string) ($profile->phone ?? ''),
                'avatar' => (string) ($detail?->avatar_url ?: ($profile->avatar_url ?? '')),
                'status' => $displayStatus,
                'accountStatus' => $profileStatus,
                'specialties' => $specializations,
                'permittedClassTypes' => $permitted,
                'specialty' => $specializations !== []
                    ? implode(' · ', $specializations)
                    : ($permitted !== [] ? implode(' · ', $permitted) : 'Spesialisasi belum diatur'),
                'bio' => (string) ($detail->bio ?? ''),
                'experience' => (int) ($detail->experience_years ?? 0),
                'rating' => $detail?->rating !== null ? number_format((float) $detail->rating, 1) : '—',
                'sessions' => count($events),
                'schedule' => $upcoming ? "{$upcoming['date']} · {$upcoming['startTime']} · {$upcoming['title']}" : 'Belum ada jadwal mendatang',
                'events' => $events,
            ];
        })->values();

        return response()->json([
            'trainers' => $trainers,
            'meta' => [
                'current_page' => $page,
                'per_page' => $isPaginated ? $perPage : $total,
                'total' => $total,
                'last_page' => $total === 0 ? 1 : (int) ceil($total / max(1, $perPage)),
            ],
        ]);
    }

    public function store(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'email', 'max:190'],
            'password' => ['required', 'string', 'min:8'],
            'fullName' => ['required', 'string', 'min:1', 'max:120'],
            'phone' => ['nullable', 'string', 'max:32'],
            'bio' => ['nullable', 'string', 'max:1000'],
            'experienceYears' => ['required', 'integer', 'min:0', 'max:60'],
            'specializations' => ['nullable', 'array', 'max:20'],
            'specializations.*' => ['string', 'max:80'],
        ]);

        $email = strtolower(trim($validated['email']));
        $fullName = trim($validated['fullName']);
        $phone = trim((string) ($validated['phone'] ?? ''));
        $bio = trim((string) ($validated['bio'] ?? ''));
        $experienceYears = (int) $validated['experienceYears'];
        $specializations = array_values(array_filter(array_map('trim', $validated['specializations'] ?? [])));

        $createdUserId = null;

        try {
            $created = $this->authAdmin->createUser($email, $validated['password'], [
                'full_name' => $fullName,
                'phone' => $phone,
            ]);

            $createdUserId = (string) ($created['id'] ?? $created['user']['id'] ?? '');
            if ($createdUserId === '') {
                throw new ApiBusinessException('Auth tidak mengembalikan ID trainer baru.', 500, 'auth_create_failed');
            }

            DB::transaction(function () use ($createdUserId, $fullName, $email, $phone, $bio, $experienceYears, $specializations): void {
                $existingProfile = DB::table('profiles')->where('id', $createdUserId)->first();
                if ($existingProfile) {
                    DB::table('profiles')->where('id', $createdUserId)->update([
                        'full_name' => $fullName,
                        'email' => $email,
                        'phone' => $phone !== '' ? $phone : null,
                        'avatar_url' => null,
                        'role' => 'trainer',
                        'status' => 'active',
                    ]);
                } else {
                    DB::table('profiles')->insert([
                        'id' => $createdUserId,
                        'full_name' => $fullName,
                        'email' => $email,
                        'phone' => $phone !== '' ? $phone : null,
                        'avatar_url' => null,
                        'role' => 'trainer',
                        'status' => 'active',
                    ]);
                }

                DB::table('trainer_profiles')->insert([
                    'user_id' => $createdUserId,
                    'bio' => $bio !== '' ? $bio : null,
                    'experience_years' => $experienceYears,
                    'specializations' => PgArray::encode($specializations),
                    'permitted_class_types' => PgArray::encode([]),
                    'avatar_url' => null,
                    'status' => 'active',
                ]);
            });

            return response()->json([
                'userId' => $createdUserId,
                'email' => $email,
                'fullName' => $fullName,
            ], 201);
        } catch (Throwable $e) {
            if ($createdUserId !== null && $createdUserId !== '') {
                try {
                    $this->authAdmin->deleteUser($createdUserId);
                } catch (Throwable) {
                    // Rollback best-effort.
                }
            }

            throw $e;
        }
    }

    public function updateProfile(Request $request, string $trainerId): JsonResponse
    {
        $validated = $request->validate([
            'name' => ['required', 'string', 'min:1', 'max:120'],
            'phone' => ['nullable', 'string', 'max:32'],
            'bio' => ['nullable', 'string', 'max:1000'],
            'experience' => ['nullable', 'integer', 'min:0', 'max:60'],
            'specialties' => ['nullable', 'array'],
            'specialties.*' => ['string', 'max:80'],
            'permittedClassTypes' => ['nullable', 'array'],
            'permittedClassTypes.*' => ['string', 'max:80'],
        ]);

        $trainer = DB::table('profiles')
            ->where('id', $trainerId)
            ->where('role', 'trainer')
            ->first();

        if (! $trainer) {
            return response()->json(['message' => 'Akun trainer tidak ditemukan.'], 404);
        }

        DB::transaction(function () use ($trainerId, $validated): void {
            DB::table('profiles')
                ->where('id', $trainerId)
                ->update([
                    'full_name' => trim($validated['name']),
                    'phone' => trim((string) ($validated['phone'] ?? '')) ?: null,
                ]);

            $trainerPayload = [
                'bio' => trim((string) ($validated['bio'] ?? '')) ?: null,
                'experience_years' => max(0, (int) ($validated['experience'] ?? 0)),
                'specializations' => PgArray::encode($validated['specialties'] ?? []),
            ];

            if (array_key_exists('permittedClassTypes', $validated)) {
                $trainerPayload['permitted_class_types'] = PgArray::encode($validated['permittedClassTypes'] ?? []);
            }

            DB::table('trainer_profiles')
                ->where('user_id', $trainerId)
                ->update($trainerPayload);
        });

        return response()->json(['message' => 'Profil trainer berhasil disimpan.']);
    }

    public function manage(Request $request, string $trainerId): JsonResponse
    {
        $validated = $request->validate([
            'action' => ['required', 'in:update,delete'],
            'email' => ['required_if:action,update', 'nullable', 'email'],
            'status' => ['required_if:action,update', 'nullable', 'in:active,inactive,suspended'],
        ]);

        $trainer = DB::table('profiles')
            ->select(['id', 'role', 'email', 'avatar_url'])
            ->where('id', $trainerId)
            ->where('role', 'trainer')
            ->first();

        if (! $trainer) {
            return response()->json(['message' => 'Akun trainer tidak ditemukan.'], 404);
        }

        if ($validated['action'] === 'update') {
            $email = strtolower(trim((string) $validated['email']));
            $status = (string) $validated['status'];

            $this->authAdmin->updateUserById($trainerId, [
                'ban_duration' => $status === 'active' ? 'none' : '876000h',
            ]);

            if ($email !== strtolower((string) ($trainer->email ?? ''))) {
                $this->authAdmin->updateUserById($trainerId, [
                    'email' => $email,
                    'email_confirm' => true,
                ]);
            }

            DB::transaction(function () use ($trainerId, $email, $status): void {
                DB::table('profiles')
                    ->where('id', $trainerId)
                    ->where('role', 'trainer')
                    ->update(['email' => $email, 'status' => $status]);

                DB::table('trainer_profiles')
                    ->where('user_id', $trainerId)
                    ->update(['status' => $status]);
            });

            ProfileRepository::forgetCache($trainerId);

            return response()->json([
                'trainerId' => $trainerId,
                'email' => $email,
                'status' => $status,
            ]);
        }

        // action === 'delete'
        $hasDependencies = DB::table('classes')->where('trainer_id', $trainerId)->exists()
            || DB::table('classes')->where('created_by', $trainerId)->exists()
            || DB::table('pt_bookings')->where('trainer_id', $trainerId)->exists();

        if ($hasDependencies) {
            throw new ApiBusinessException(
                'Akun ini memiliki jadwal atau riwayat booking. Ubah status menjadi Tidak aktif agar riwayat tetap tersimpan.',
                409,
                'trainer_has_history'
            );
        }

        $trainerAvatar = (string) DB::table('trainer_profiles')->where('user_id', $trainerId)->value('avatar_url');

        $this->authAdmin->deleteUser($trainerId);

        // Hapus profil & trainer_profile bila tidak otomatis ter-cascade (misal di SQLite test).
        DB::table('trainer_profiles')->where('user_id', $trainerId)->delete();
        DB::table('profiles')->where('id', $trainerId)->delete();

        foreach (array_unique(array_filter([$trainerAvatar, (string) ($trainer->avatar_url ?? '')])) as $url) {
            $this->storage->removeByPublicUrl($url);
        }

        return response()->json([
            'trainerId' => $trainerId,
            'deleted' => true,
        ]);
    }
}
