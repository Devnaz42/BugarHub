<?php

namespace App\Services\Supabase;

use Illuminate\Http\Client\PendingRequest;
use Illuminate\Http\Client\Response;
use Illuminate\Support\Facades\Http;

class SupabaseAuthService
{
    /**
     * @return array<string, mixed>
     */
    public function signInWithPassword(string $email, string $password): array
    {
        $response = $this->anonClient()->post($this->endpoint('/auth/v1/token?grant_type=password'), [
            'email' => strtolower(trim($email)),
            'password' => $password,
        ]);

        if (! $response->successful()) {
            throw $this->mapAuthError($response, 'Email atau password tidak valid.');
        }

        return (array) $response->json();
    }

    /**
     * @param  array<string, mixed>  $metadata
     * @return array<string, mixed>
     */
    public function signUp(string $email, string $password, array $metadata = []): array
    {
        $response = $this->anonClient()->post($this->endpoint('/auth/v1/signup'), [
            'email' => strtolower(trim($email)),
            'password' => $password,
            'data' => $metadata,
        ]);

        if (! $response->successful()) {
            throw $this->mapAuthError($response, 'Pendaftaran akun gagal. Silakan coba lagi.');
        }

        return (array) $response->json();
    }

    /**
     * @return array<string, mixed>
     */
    public function refreshSession(string $refreshToken): array
    {
        $response = $this->anonClient()->post($this->endpoint('/auth/v1/token?grant_type=refresh_token'), [
            'refresh_token' => $refreshToken,
        ]);

        if (! $response->successful()) {
            throw $this->mapAuthError($response, 'Sesi login tidak dapat diperbarui. Silakan login kembali.');
        }

        return (array) $response->json();
    }

    public function signOut(string $accessToken): void
    {
        if (trim($accessToken) === '') {
            return;
        }

        $this->anonClient()
            ->withToken($accessToken)
            ->post($this->endpoint('/auth/v1/logout'));
    }

    public function sendPasswordReset(string $email, ?string $redirectTo = null): void
    {
        $payload = [
            'email' => strtolower(trim($email)),
        ];

        $url = $this->endpoint('/auth/v1/recover');
        if ($redirectTo !== null && trim($redirectTo) !== '') {
            $url .= '?redirect_to='.urlencode(trim($redirectTo));
        }

        $response = $this->anonClient()->post($url, $payload);

        if (! $response->successful()) {
            throw $this->mapAuthError($response, 'Gagal mengirim tautan reset password.');
        }
    }

    private function anonClient(): PendingRequest
    {
        $anonKey = (string) config('services.supabase.anon_key', '');

        if ($anonKey === '') {
            throw new SupabaseAuthException(
                'Konfigurasi SUPABASE_ANON_KEY belum diatur di server.',
                500,
                'supabase_not_configured'
            );
        }

        return Http::timeout(10)
            ->acceptJson()
            ->withHeaders([
                'apikey' => $anonKey,
            ]);
    }

    private function endpoint(string $path): string
    {
        $baseUrl = rtrim((string) config('services.supabase.url', ''), '/');

        if ($baseUrl === '') {
            throw new SupabaseAuthException(
                'Konfigurasi SUPABASE_URL belum diatur di server.',
                500,
                'supabase_not_configured'
            );
        }

        return $baseUrl.$path;
    }

    private function mapAuthError(Response $response, string $fallbackMessage): SupabaseAuthException
    {
        $payload = (array) $response->json();
        $rawMessage = (string) ($payload['msg'] ?? $payload['error_description'] ?? $payload['message'] ?? '');
        $normalized = strtolower($rawMessage);

        if (str_contains($normalized, 'invalid login credentials')) {
            return new SupabaseAuthException(
                'Email atau password yang kamu masukkan salah.',
                401,
                'invalid_credentials'
            );
        }

        if (str_contains($normalized, 'email not confirmed')) {
            return new SupabaseAuthException(
                'Email belum diverifikasi. Silakan periksa kotak masuk email kamu.',
                403,
                'email_not_confirmed'
            );
        }

        if (str_contains($normalized, 'already registered') || str_contains($normalized, 'user already exists')) {
            return new SupabaseAuthException(
                'Email sudah terdaftar. Silakan gunakan email lain.',
                422,
                'email_already_registered'
            );
        }

        $status = $response->status();
        $httpStatus = ($status >= 400 && $status < 600) ? $status : 400;

        return new SupabaseAuthException(
            $rawMessage !== '' ? $rawMessage : $fallbackMessage,
            $httpStatus,
            isset($payload['error_code']) ? (string) $payload['error_code'] : 'supabase_auth_error'
        );
    }
}
