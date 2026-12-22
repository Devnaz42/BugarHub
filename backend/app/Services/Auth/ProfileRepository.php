<?php

namespace App\Services\Auth;

use App\Services\Supabase\SupabaseAuthException;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;

class ProfileRepository
{
    private const PROFILE_CACHE_TTL_SECONDS = 30;

    /**
     * Memuat profil pengguna aktif dari public.profiles (+ trainer_profiles bila role = trainer).
     * Di-cache singkat (30 detik) untuk menghindari query duplikat saat beberapa endpoint dipanggil paralel.
     *
     * @return array<string, mixed>
     */
    public function findActiveUserProfile(string $userId, ?string $fallbackEmail = null, bool $useCache = false): array
    {
        if (! $useCache || app()->runningUnitTests()) {
            return $this->queryActiveUserProfile($userId, $fallbackEmail);
        }

        return Cache::remember(
            self::cacheKey($userId),
            self::PROFILE_CACHE_TTL_SECONDS,
            fn (): array => $this->queryActiveUserProfile($userId, $fallbackEmail)
        );
    }

    public static function forgetCache(string $userId): void
    {
        Cache::forget(self::cacheKey($userId));
    }

    private static function cacheKey(string $userId): string
    {
        return "auth:active_profile:{$userId}";
    }

    /**
     * @return array<string, mixed>
     */
    private function queryActiveUserProfile(string $userId, ?string $fallbackEmail = null): array
    {
        $profile = DB::table('profiles')
            ->select(['id', 'full_name', 'email', 'phone', 'avatar_url', 'role', 'status'])
            ->where('id', $userId)
            ->first();

        if (! $profile) {
            throw new SupabaseAuthException('Profil pengguna tidak ditemukan.', 403, 'profile_not_found');
        }

        if ((string) $profile->status !== 'active') {
            throw new SupabaseAuthException('Akun kamu sedang tidak aktif.', 403, 'account_inactive');
        }

        $role = (string) $profile->role;
        $avatarUrl = (string) ($profile->avatar_url ?? '');
        $trainerProfileData = null;

        if ($role === 'trainer') {
            $trainer = DB::table('trainer_profiles')
                ->select([
                    'user_id',
                    'specializations',
                    'permitted_class_types',
                    'avatar_url',
                    'bio',
                    'experience_years',
                    'rating',
                    'status',
                ])
                ->where('user_id', $userId)
                ->first();

            if (! $trainer || (string) $trainer->status !== 'active') {
                throw new SupabaseAuthException(
                    'Profil Trainer belum tersedia atau tidak aktif.',
                    403,
                    'trainer_inactive'
                );
            }

            $specializations = $this->normalizePostgresTextArray($trainer->specializations);
            $permittedClassTypes = $this->normalizePostgresTextArray($trainer->permitted_class_types);

            if (! empty($trainer->avatar_url)) {
                $avatarUrl = (string) $trainer->avatar_url;
            }

            $trainerProfileData = [
                'specializations' => $specializations,
                'permitted_class_types' => $permittedClassTypes,
                'avatar_url' => (string) ($trainer->avatar_url ?? ''),
                'bio' => (string) ($trainer->bio ?? ''),
                'experience_years' => (int) ($trainer->experience_years ?? 0),
                'rating' => $trainer->rating !== null ? (float) $trainer->rating : null,
                'status' => (string) $trainer->status,
            ];
        }

        $email = (string) ($profile->email ?: ($fallbackEmail ?? ''));
        $fullName = trim((string) ($profile->full_name ?? ''));
        if ($fullName === '') {
            $fullName = $email !== '' ? explode('@', $email)[0] : 'Pengguna BugarHub';
        }

        return [
            'id' => (string) $profile->id,
            'full_name' => $fullName,
            'email' => $email,
            'phone' => (string) ($profile->phone ?? ''),
            'avatar_url' => $avatarUrl,
            'role' => $role,
            'status' => (string) $profile->status,
            'trainer_profile' => $trainerProfileData,
        ];
    }

    /**
     * Mengonversi kolom array PostgreSQL (misal "{Yoga,HIIT}") atau JSON array ke array PHP.
     *
     * @return array<int, string>
     */
    private function normalizePostgresTextArray(mixed $value): array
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
