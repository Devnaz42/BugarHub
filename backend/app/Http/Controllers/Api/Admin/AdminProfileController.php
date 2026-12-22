<?php

namespace App\Http\Controllers\Api\Admin;

use App\Http\Controllers\Controller;
use App\Services\Supabase\SupabaseAuthAdminService;
use App\Services\Supabase\SupabaseStorageService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class AdminProfileController extends Controller
{
    public function __construct(
        private readonly SupabaseStorageService $storage,
        private readonly SupabaseAuthAdminService $authAdmin,
    ) {}

    public function show(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');
        $userId = (string) $authUser['id'];

        $profile = DB::table('profiles')
            ->select(['id', 'full_name', 'email', 'phone', 'avatar_url', 'role', 'status'])
            ->where('id', $userId)
            ->where('role', 'admin')
            ->first();

        if (! $profile) {
            return response()->json(['message' => 'Profil Admin tidak ditemukan.'], 404);
        }

        $settings = DB::table('user_settings')
            ->select(['weekly_report', 'class_reminders', 'workout_tips', 'account_alerts'])
            ->where('user_id', $userId)
            ->first();

        return response()->json([
            'profile' => [
                'id' => $userId,
                'fullName' => (string) ($profile->full_name ?? ''),
                'email' => (string) ($profile->email ?? ''),
                'phone' => (string) ($profile->phone ?? ''),
                'avatarUrl' => (string) ($profile->avatar_url ?? ''),
                'role' => (string) $profile->role,
                'status' => (string) $profile->status,
            ],
            'settings' => [
                'weeklyReport' => $settings !== null ? (bool) $settings->weekly_report : true,
                'classReminders' => $settings !== null ? (bool) $settings->class_reminders : true,
                'accountAlerts' => $settings !== null ? (bool) $settings->account_alerts : true,
                'workoutTips' => $settings !== null ? (bool) $settings->workout_tips : false,
            ],
        ]);
    }

    public function update(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');
        $userId = (string) $authUser['id'];

        $validated = $request->validate([
            'fullName' => ['required', 'string', 'min:1', 'max:120'],
            'phone' => ['nullable', 'string', 'max:32'],
        ]);

        DB::table('profiles')
            ->where('id', $userId)
            ->where('role', 'admin')
            ->update([
                'full_name' => trim($validated['fullName']),
                'phone' => trim((string) ($validated['phone'] ?? '')) ?: null,
            ]);

        $profile = DB::table('profiles')
            ->select(['id', 'full_name', 'email', 'phone', 'avatar_url', 'role', 'status'])
            ->where('id', $userId)
            ->first();

        return response()->json([
            'profile' => [
                'id' => (string) $profile->id,
                'fullName' => (string) ($profile->full_name ?? ''),
                'email' => (string) ($profile->email ?? ''),
                'phone' => (string) ($profile->phone ?? ''),
                'avatarUrl' => (string) ($profile->avatar_url ?? ''),
                'role' => (string) $profile->role,
                'status' => (string) $profile->status,
            ],
        ]);
    }

    public function uploadAvatar(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');
        $userId = (string) $authUser['id'];

        $validated = $request->validate([
            'avatar' => ['required', 'file', 'mimes:jpg,jpeg,png,webp', 'max:1024'],
        ]);

        $previousUrl = (string) DB::table('profiles')->where('id', $userId)->value('avatar_url');
        $newUrl = $this->storage->uploadAvatar($userId, $validated['avatar']);

        DB::table('profiles')
            ->where('id', $userId)
            ->where('role', 'admin')
            ->update(['avatar_url' => $newUrl]);

        if ($previousUrl !== '' && $previousUrl !== $newUrl) {
            $this->storage->removeByPublicUrl($previousUrl);
        }

        return response()->json(['avatarUrl' => $newUrl]);
    }

    public function updateSettings(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');
        $userId = (string) $authUser['id'];

        $validated = $request->validate([
            'weeklyReport' => ['required', 'boolean'],
            'classReminders' => ['required', 'boolean'],
            'workoutTips' => ['required', 'boolean'],
            'accountAlerts' => ['required', 'boolean'],
        ]);

        $existing = DB::table('user_settings')->where('user_id', $userId)->first();
        $now = now()->toIso8601String();

        DB::table('user_settings')->upsert(
            [
                'user_id' => $userId,
                'weekly_report' => (bool) $validated['weeklyReport'],
                'class_reminders' => (bool) $validated['classReminders'],
                'workout_tips' => (bool) $validated['workoutTips'],
                'account_alerts' => (bool) $validated['accountAlerts'],
                'created_at' => $existing->created_at ?? $now,
                'updated_at' => $now,
            ],
            ['user_id'],
            ['weekly_report', 'class_reminders', 'workout_tips', 'account_alerts', 'updated_at']
        );

        return response()->json(['settings' => $validated]);
    }

    public function updateEmail(Request $request): JsonResponse
    {
        $token = (string) $request->attributes->get('auth_token');
        $validated = $request->validate([
            'email' => ['required', 'email'],
        ]);

        $nextEmail = strtolower(trim($validated['email']));
        $result = $this->authAdmin->updateSelfUser($token, ['email' => $nextEmail]);

        return response()->json([
            'email' => (string) ($result['email'] ?? $nextEmail),
            'pendingEmail' => (string) ($result['new_email'] ?? ''),
        ]);
    }

    public function updatePassword(Request $request): JsonResponse
    {
        $token = (string) $request->attributes->get('auth_token');
        $validated = $request->validate([
            'currentPassword' => ['nullable', 'string'],
            'newPassword' => ['required', 'string', 'min:8'],
        ]);

        $payload = ['password' => $validated['newPassword']];
        if (! empty($validated['currentPassword'])) {
            $payload['current_password'] = $validated['currentPassword'];
        }

        $this->authAdmin->updateSelfUser($token, $payload);

        return response()->json(['message' => 'Kata sandi berhasil diperbarui.']);
    }
}
