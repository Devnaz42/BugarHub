<?php

namespace App\Services\Supabase;

use Illuminate\Http\Client\PendingRequest;
use Illuminate\Support\Facades\Http;

class SupabaseAuthAdminService
{
    /**
     * Membuat akun user Auth baru di Supabase (menggantikan create-trainer-account Edge Function).
     *
     * @param  array<string, mixed>  $userMetadata
     * @return array<string, mixed>
     */
    public function createUser(string $email, string $password, array $userMetadata = []): array
    {
        $response = $this->serviceClient()->post($this->endpoint('/auth/v1/admin/users'), [
            'email' => strtolower(trim($email)),
            'password' => $password,
            'email_confirm' => true,
            'user_metadata' => $userMetadata,
        ]);

        if (! $response->successful()) {
            $payload = (array) $response->json();
            $msg = (string) ($payload['msg'] ?? $payload['message'] ?? 'Gagal membuat akun Auth baru.');

            throw new SupabaseAuthException($msg, $response->status() >= 400 ? $response->status() : 400, 'admin_create_user_failed');
        }

        return (array) $response->json();
    }

    /**
     * Memperbarui atribut user Auth (email, ban_duration, password) oleh admin.
     *
     * @param  array<string, mixed>  $attributes
     * @return array<string, mixed>
     */
    public function updateUserById(string $userId, array $attributes): array
    {
        $response = $this->serviceClient()->put(
            $this->endpoint('/auth/v1/admin/users/'.rawurlencode($userId)),
            $attributes
        );

        if (! $response->successful()) {
            $payload = (array) $response->json();
            $msg = (string) ($payload['msg'] ?? $payload['message'] ?? 'Gagal memperbarui akun Auth.');

            throw new SupabaseAuthException($msg, $response->status() >= 400 ? $response->status() : 400, 'admin_update_user_failed');
        }

        return (array) $response->json();
    }

    /**
     * Menghapus akun user Auth secara permanen (termasuk rollback bila insert DB gagal).
     */
    public function deleteUser(string $userId): void
    {
        $response = $this->serviceClient()->delete(
            $this->endpoint('/auth/v1/admin/users/'.rawurlencode($userId))
        );

        if (! $response->successful() && $response->status() !== 404) {
            $payload = (array) $response->json();
            $msg = (string) ($payload['msg'] ?? $payload['message'] ?? 'Gagal menghapus akun Auth.');

            throw new SupabaseAuthException($msg, $response->status() >= 400 ? $response->status() : 400, 'admin_delete_user_failed');
        }
    }

    /**
     * Memperbarui email atau kata sandi milik user yang sedang login (admin self-update).
     *
     * @param  array<string, mixed>  $attributes
     * @return array<string, mixed>
     */
    public function updateSelfUser(string $accessToken, array $attributes): array
    {
        $anonKey = (string) config('services.supabase.anon_key', '');
        if ($anonKey === '') {
            throw new SupabaseAuthException('Konfigurasi SUPABASE_ANON_KEY belum diatur.', 500, 'supabase_not_configured');
        }

        $response = Http::timeout(10)
            ->acceptJson()
            ->withHeaders(['apikey' => $anonKey])
            ->withToken($accessToken)
            ->put($this->endpoint('/auth/v1/user'), $attributes);

        if (! $response->successful()) {
            $payload = (array) $response->json();
            $msg = (string) ($payload['msg'] ?? $payload['message'] ?? 'Gagal memperbarui data akun.');

            throw new SupabaseAuthException($msg, $response->status() >= 400 ? $response->status() : 400, 'self_update_failed');
        }

        return (array) $response->json();
    }

    private function serviceClient(): PendingRequest
    {
        $serviceKey = (string) config('services.supabase.service_role_key', '');
        if ($serviceKey === '') {
            throw new SupabaseAuthException('SUPABASE_SERVICE_ROLE_KEY belum dikonfigurasi.', 500, 'supabase_not_configured');
        }

        return Http::timeout(12)
            ->acceptJson()
            ->withHeaders([
                'apikey' => $serviceKey,
                'Authorization' => "Bearer {$serviceKey}",
            ]);
    }

    private function endpoint(string $path): string
    {
        $baseUrl = rtrim((string) config('services.supabase.url', ''), '/');
        if ($baseUrl === '') {
            throw new SupabaseAuthException('SUPABASE_URL belum dikonfigurasi.', 500, 'supabase_not_configured');
        }

        return $baseUrl.$path;
    }
}
