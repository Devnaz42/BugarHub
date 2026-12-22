<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use App\Services\Auth\ProfileRepository;
use App\Services\Supabase\SupabaseAuthAdminService;
use App\Services\Supabase\SupabaseAuthException;
use App\Services\Supabase\SupabaseAuthService;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;

class AuthController extends Controller
{
    public function __construct(
        private readonly SupabaseAuthService $supabaseAuth,
        private readonly SupabaseAuthAdminService $supabaseAuthAdmin,
        private readonly ProfileRepository $profiles,
    ) {}

    public function login(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'email'],
            'password' => ['required', 'string'],
            'portal' => ['nullable', 'in:member,staff'],
        ]);

        $session = $this->supabaseAuth->signInWithPassword(
            $validated['email'],
            $validated['password']
        );

        $accessToken = (string) ($session['access_token'] ?? '');
        $supabaseUser = (array) ($session['user'] ?? []);
        $userId = (string) ($supabaseUser['id'] ?? '');

        if ($accessToken === '' || $userId === '') {
            throw new SupabaseAuthException('Login gagal. Silakan coba kembali.', 401, 'invalid_session');
        }

        try {
            $user = $this->profiles->findActiveUserProfile(
                $userId,
                isset($supabaseUser['email']) ? (string) $supabaseUser['email'] : $validated['email']
            );
        } catch (SupabaseAuthException $e) {
            $this->supabaseAuth->signOut($accessToken);
            throw $e;
        }

        $portal = $validated['portal'] ?? null;
        if ($portal === 'member' && $user['role'] !== 'member') {
            $this->supabaseAuth->signOut($accessToken);
            throw new SupabaseAuthException(
                'Akun ini bukan akun Member. Silakan gunakan portal yang sesuai.',
                403,
                'portal_mismatch'
            );
        }

        if ($portal === 'staff' && ! in_array($user['role'], ['admin', 'trainer'], true)) {
            $this->supabaseAuth->signOut($accessToken);
            throw new SupabaseAuthException(
                'Akun ini tidak memiliki akses staf.',
                403,
                'portal_mismatch'
            );
        }

        $user['provider'] = (string) ($supabaseUser['app_metadata']['provider'] ?? 'email');

        return response()->json([
            'access_token' => $accessToken,
            'refresh_token' => (string) ($session['refresh_token'] ?? ''),
            'token_type' => (string) ($session['token_type'] ?? 'bearer'),
            'expires_in' => isset($session['expires_in']) ? (int) $session['expires_in'] : null,
            'expires_at' => isset($session['expires_at']) ? (int) $session['expires_at'] : null,
            'user' => $user,
        ]);
    }

    public function register(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'full_name' => ['required', 'string', 'min:2', 'max:120'],
            'email' => ['required', 'email', 'max:190'],
            'phone' => ['nullable', 'string', 'max:30'],
            'password' => ['required', 'string', 'min:6', 'confirmed'],
        ]);

        $result = $this->supabaseAuth->signUp(
            $validated['email'],
            $validated['password'],
            [
                'full_name' => trim($validated['full_name']),
                'phone' => trim((string) ($validated['phone'] ?? '')),
            ]
        );

        $hasAutoSession = ! empty($result['access_token']);
        if ($hasAutoSession) {
            // Ikuti alur BugarHub saat ini: akhiri sesi otomatis agar user login eksplisit.
            $this->supabaseAuth->signOut((string) $result['access_token']);
        }

        return response()->json([
            'message' => $hasAutoSession
                ? 'Akun berhasil dibuat! Silakan login untuk melanjutkan.'
                : 'Akun berhasil dibuat. Silakan periksa email untuk verifikasi sebelum login.',
            'requires_email_verification' => ! $hasAutoSession,
            'user' => [
                'id' => (string) ($result['user']['id'] ?? $result['id'] ?? ''),
                'email' => (string) ($result['user']['email'] ?? $result['email'] ?? strtolower(trim($validated['email']))),
            ],
        ], 201);
    }

    public function refresh(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'refresh_token' => ['required', 'string'],
        ]);

        $session = $this->supabaseAuth->refreshSession($validated['refresh_token']);
        $accessToken = (string) ($session['access_token'] ?? '');
        $supabaseUser = (array) ($session['user'] ?? []);
        $userId = (string) ($supabaseUser['id'] ?? '');

        if ($accessToken === '' || $userId === '') {
            throw new SupabaseAuthException('Sesi login tidak valid. Silakan login kembali.', 401, 'invalid_session');
        }

        $user = $this->profiles->findActiveUserProfile(
            $userId,
            isset($supabaseUser['email']) ? (string) $supabaseUser['email'] : null
        );
        $user['provider'] = (string) ($supabaseUser['app_metadata']['provider'] ?? 'email');

        return response()->json([
            'access_token' => $accessToken,
            'refresh_token' => (string) ($session['refresh_token'] ?? ''),
            'token_type' => (string) ($session['token_type'] ?? 'bearer'),
            'expires_in' => isset($session['expires_in']) ? (int) $session['expires_in'] : null,
            'expires_at' => isset($session['expires_at']) ? (int) $session['expires_at'] : null,
            'user' => $user,
        ]);
    }

    public function logout(Request $request): JsonResponse
    {
        $token = (string) $request->attributes->get('auth_token', $request->bearerToken() ?? '');
        $this->supabaseAuth->signOut($token);

        return response()->json([
            'message' => 'Berhasil keluar dari akun.',
        ]);
    }

    public function forgotPassword(Request $request): JsonResponse
    {
        $validated = $request->validate([
            'email' => ['required', 'email'],
            'redirect_to' => ['nullable', 'url'],
        ]);

        $this->supabaseAuth->sendPasswordReset(
            $validated['email'],
            $validated['redirect_to'] ?? null
        );

        return response()->json([
            'message' => 'Jika email terdaftar, tautan reset password telah dikirim.',
        ]);
    }

    public function me(Request $request): JsonResponse
    {
        return response()->json([
            'user' => $request->attributes->get('auth_user'),
        ]);
    }

    public function updatePassword(Request $request): JsonResponse
    {
        $token = (string) $request->attributes->get('auth_token', $request->bearerToken() ?? '');
        $validated = $request->validate([
            'currentPassword' => ['nullable', 'string'],
            'newPassword' => ['required', 'string', 'min:8'],
        ]);

        $payload = ['password' => $validated['newPassword']];
        if (! empty($validated['currentPassword'])) {
            $payload['current_password'] = $validated['currentPassword'];
        }

        $this->supabaseAuthAdmin->updateSelfUser($token, $payload);

        return response()->json([
            'message' => 'Kata sandi berhasil diperbarui.',
        ]);
    }
}
