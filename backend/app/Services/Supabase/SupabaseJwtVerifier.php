<?php

namespace App\Services\Supabase;

use Firebase\JWT\JWK;
use Firebase\JWT\JWT;
use Firebase\JWT\Key;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\Http;
use Throwable;

class SupabaseJwtVerifier
{
    private const JWKS_CACHE_KEY = 'supabase:auth:jwks';
    private const JWKS_CACHE_TTL_SECONDS = 3600;

    /**
     * Memverifikasi JWT akses dari Supabase Auth menggunakan JWKS (ECC P-256 / RS256)
     * atau HS256 fallback jika SUPABASE_JWT_SECRET disetel.
     *
     * @return array<string, mixed>
     */
    public function verify(string $token): array
    {
        $token = trim($token);

        if ($token === '') {
            throw new SupabaseAuthException('Token autentikasi tidak ditemukan.', 401, 'missing_token');
        }

        $header = $this->decodeHeader($token);
        $alg = (string) ($header['alg'] ?? '');

        if ($alg === '') {
            throw new SupabaseAuthException('Header token autentikasi tidak valid.', 401, 'invalid_token');
        }

        $claims = str_starts_with($alg, 'HS')
            ? $this->verifyWithSharedSecret($token, $alg)
            : $this->verifyWithJwks($token, $header);

        $this->validateStandardClaims($claims);

        return $claims;
    }

    /**
     * Mengambil JWKS publik dari Supabase Auth (di-cache agar cepat).
     *
     * @return array<string, mixed>
     */
    public function fetchJwks(bool $forceRefresh = false): array
    {
        if ($forceRefresh) {
            Cache::forget(self::JWKS_CACHE_KEY);
        }

        return Cache::remember(self::JWKS_CACHE_KEY, self::JWKS_CACHE_TTL_SECONDS, function (): array {
            $supabaseUrl = rtrim((string) config('services.supabase.url'), '/');

            if ($supabaseUrl === '') {
                throw new SupabaseAuthException(
                    'Konfigurasi SUPABASE_URL belum diatur di server.',
                    500,
                    'supabase_not_configured'
                );
            }

            $response = Http::timeout(8)
                ->acceptJson()
                ->get("{$supabaseUrl}/auth/v1/.well-known/jwks.json");

            if (! $response->successful()) {
                throw new SupabaseAuthException(
                    'Gagal mengambil kunci verifikasi autentikasi dari Supabase.',
                    503,
                    'jwks_fetch_failed'
                );
            }

            $payload = $response->json();

            if (! is_array($payload) || ! isset($payload['keys']) || ! is_array($payload['keys'])) {
                throw new SupabaseAuthException(
                    'Format JWKS Supabase tidak valid.',
                    503,
                    'jwks_invalid'
                );
            }

            return $payload;
        });
    }

    /**
     * @return array<string, mixed>
     */
    private function decodeHeader(string $token): array
    {
        $segments = explode('.', $token);

        if (count($segments) !== 3) {
            throw new SupabaseAuthException('Format token autentikasi tidak valid.', 401, 'invalid_token');
        }

        try {
            $decoded = json_decode(JWT::urlsafeB64Decode($segments[0]), true, 512, JSON_THROW_ON_ERROR);
        } catch (Throwable) {
            throw new SupabaseAuthException('Header token tidak dapat dibaca.', 401, 'invalid_token');
        }

        if (! is_array($decoded)) {
            throw new SupabaseAuthException('Header token tidak valid.', 401, 'invalid_token');
        }

        return $decoded;
    }

    /**
     * @param  array<string, mixed>  $header
     * @return array<string, mixed>
     */
    private function verifyWithJwks(string $token, array $header): array
    {
        $jwks = $this->fetchJwks(false);

        $kid = isset($header['kid']) ? (string) $header['kid'] : null;
        if ($kid !== null && ! $this->jwksContainsKid($jwks, $kid)) {
            // Kunci mungkin baru dirotasi di Supabase; segarkan cache sekali.
            $jwks = $this->fetchJwks(true);
        }

        try {
            $keys = JWK::parseKeySet($jwks);
            $decoded = JWT::decode($token, $keys);
        } catch (Throwable $e) {
            throw new SupabaseAuthException(
                $this->friendlyJwtError($e),
                401,
                'invalid_token'
            );
        }

        return $this->objectToArray($decoded);
    }

    /**
     * @return array<string, mixed>
     */
    private function verifyWithSharedSecret(string $token, string $alg): array
    {
        $secret = (string) config('services.supabase.jwt_secret', '');

        if ($secret === '') {
            throw new SupabaseAuthException(
                'Token HS256 tidak didukung tanpa SUPABASE_JWT_SECRET.',
                401,
                'unsupported_token_alg'
            );
        }

        try {
            $decoded = JWT::decode($token, new Key($secret, $alg));
        } catch (Throwable $e) {
            throw new SupabaseAuthException(
                $this->friendlyJwtError($e),
                401,
                'invalid_token'
            );
        }

        return $this->objectToArray($decoded);
    }

    /**
     * @param  array<string, mixed>  $jwks
     */
    private function jwksContainsKid(array $jwks, string $kid): bool
    {
        foreach ($jwks['keys'] ?? [] as $key) {
            if (is_array($key) && (string) ($key['kid'] ?? '') === $kid) {
                return true;
            }
        }

        return false;
    }

    /**
     * @param  array<string, mixed>  $claims
     */
    private function validateStandardClaims(array $claims): void
    {
        $subject = (string) ($claims['sub'] ?? '');
        if ($subject === '') {
            throw new SupabaseAuthException('Identitas pengguna pada token tidak ditemukan.', 401, 'invalid_token');
        }

        $supabaseUrl = rtrim((string) config('services.supabase.url'), '/');
        if ($supabaseUrl !== '' && isset($claims['iss'])) {
            $expectedIssuer = "{$supabaseUrl}/auth/v1";
            if ((string) $claims['iss'] !== $expectedIssuer) {
                throw new SupabaseAuthException('Penerbit token autentikasi tidak valid.', 401, 'invalid_issuer');
            }
        }
    }

    private function friendlyJwtError(Throwable $e): string
    {
        $message = strtolower($e->getMessage());

        if (str_contains($message, 'expired')) {
            return 'Sesi login telah berakhir. Silakan login kembali.';
        }

        return 'Token autentikasi tidak valid atau telah kedaluwarsa.';
    }

    /**
     * @return array<string, mixed>
     */
    private function objectToArray(object $value): array
    {
        return json_decode(json_encode($value, JSON_THROW_ON_ERROR), true, 512, JSON_THROW_ON_ERROR);
    }
}
