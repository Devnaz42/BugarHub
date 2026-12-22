<?php

namespace App\Http\Middleware;

use App\Services\Auth\ProfileRepository;
use App\Services\Supabase\SupabaseAuthException;
use App\Services\Supabase\SupabaseJwtVerifier;
use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class VerifySupabaseJwt
{
    public function __construct(
        private readonly SupabaseJwtVerifier $jwtVerifier,
        private readonly ProfileRepository $profiles,
    ) {}

    public function handle(Request $request, Closure $next): Response
    {
        $token = $request->bearerToken();

        if (! $token) {
            throw new SupabaseAuthException(
                'Sesi login tidak ditemukan. Silakan login kembali.',
                401,
                'missing_token'
            );
        }

        $claims = $this->jwtVerifier->verify($token);
        $userId = (string) ($claims['sub'] ?? '');
        $tokenEmail = isset($claims['email']) ? (string) $claims['email'] : null;

        $user = $this->profiles->findActiveUserProfile($userId, $tokenEmail, true);
        $user['provider'] = (string) ($claims['app_metadata']['provider'] ?? 'email');

        $request->attributes->set('auth_user', $user);
        $request->attributes->set('auth_claims', $claims);
        $request->attributes->set('auth_token', $token);

        return $next($request);
    }
}
