<?php

namespace App\Http\Controllers\Api\Member;

use App\Http\Controllers\Controller;
use App\Services\Auth\ProfileRepository;
use App\Services\Supabase\SupabaseStorageService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class MemberProfileController extends Controller
{
    public function __construct(
        private readonly SupabaseStorageService $storage,
    ) {}

    public function show(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        return response()->json([
            'profile' => [
                'id' => (string) ($authUser['id'] ?? ''),
                'name' => (string) ($authUser['full_name'] ?? ''),
                'full_name' => (string) ($authUser['full_name'] ?? ''),
                'email' => (string) ($authUser['email'] ?? ''),
                'phone' => (string) ($authUser['phone'] ?? ''),
                'avatarUrl' => (string) ($authUser['avatar_url'] ?? ''),
                'avatar_url' => (string) ($authUser['avatar_url'] ?? ''),
                'role' => (string) ($authUser['role'] ?? 'member'),
            ],
        ]);
    }

    public function update(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $validated = $request->validate([
            'full_name' => ['required', 'string', 'min:1', 'max:80'],
            'phone' => ['nullable', 'string', 'max:32'],
        ]);

        $normalizedName = trim($validated['full_name']);
        $normalizedPhone = trim((string) ($validated['phone'] ?? ''));

        DB::table('profiles')
            ->where('id', $authUser['id'])
            ->update([
                'full_name' => $normalizedName,
                'phone' => $normalizedPhone !== '' ? $normalizedPhone : null,
            ]);

        ProfileRepository::forgetCache((string) $authUser['id']);

        $row = DB::table('profiles')
            ->select(['id', 'full_name', 'email', 'phone', 'avatar_url', 'role'])
            ->where('id', $authUser['id'])
            ->first();

        return response()->json([
            'message' => 'Profil berhasil diperbarui.',
            'profile' => $this->mapProfile($row, (string) ($authUser['email'] ?? '')),
        ]);
    }

    public function uploadAvatar(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $validated = $request->validate([
            'avatar' => ['required', 'file', 'mimes:jpg,jpeg,png,webp', 'max:1024'],
        ]);

        $previousUrl = (string) DB::table('profiles')
            ->where('id', $authUser['id'])
            ->value('avatar_url');

        $newUrl = $this->storage->uploadAvatar((string) $authUser['id'], $validated['avatar']);

        DB::table('profiles')
            ->where('id', $authUser['id'])
            ->update(['avatar_url' => $newUrl]);

        if ($previousUrl !== '' && $previousUrl !== $newUrl) {
            $this->storage->removeByPublicUrl($previousUrl);
        }

        $row = DB::table('profiles')
            ->select(['id', 'full_name', 'email', 'phone', 'avatar_url', 'role'])
            ->where('id', $authUser['id'])
            ->first();

        return response()->json([
            'message' => 'Foto profil berhasil diperbarui.',
            'profile' => $this->mapProfile($row, (string) ($authUser['email'] ?? '')),
        ]);
    }

    public function deleteAvatar(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $previousUrl = (string) DB::table('profiles')
            ->where('id', $authUser['id'])
            ->value('avatar_url');

        DB::table('profiles')
            ->where('id', $authUser['id'])
            ->update(['avatar_url' => null]);

        if ($previousUrl !== '') {
            $this->storage->removeByPublicUrl($previousUrl);
        }

        $row = DB::table('profiles')
            ->select(['id', 'full_name', 'email', 'phone', 'avatar_url', 'role'])
            ->where('id', $authUser['id'])
            ->first();

        return response()->json([
            'message' => 'Foto profil berhasil dihapus.',
            'profile' => $this->mapProfile($row, (string) ($authUser['email'] ?? '')),
        ]);
    }

    /**
     * @return array<string, mixed>
     */
    private function mapProfile(object $row, string $fallbackEmail = ''): array
    {
        return [
            'id' => (string) $row->id,
            'name' => (string) ($row->full_name ?? ''),
            'full_name' => (string) ($row->full_name ?? ''),
            'email' => (string) ($row->email ?: $fallbackEmail),
            'phone' => (string) ($row->phone ?? ''),
            'avatarUrl' => (string) ($row->avatar_url ?? ''),
            'avatar_url' => (string) ($row->avatar_url ?? ''),
            'role' => (string) ($row->role ?? 'member'),
        ];
    }
}
