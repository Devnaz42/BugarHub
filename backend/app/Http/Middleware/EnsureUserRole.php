<?php

namespace App\Http\Middleware;

use Closure;
use Illuminate\Http\Request;
use Symfony\Component\HttpFoundation\Response;

class EnsureUserRole
{
    public function handle(Request $request, Closure $next, string ...$allowedRoles): Response
    {
        $user = $request->attributes->get('auth_user');

        if (! is_array($user) || empty($user['role'])) {
            return response()->json([
                'message' => 'Sesi login tidak ditemukan. Silakan login kembali.',
                'code' => 'unauthenticated',
            ], 401);
        }

        $normalizedAllowed = array_map(
            static fn (string $role): string => strtolower(trim($role)),
            $allowedRoles
        );

        $userRole = strtolower((string) $user['role']);

        if (! in_array($userRole, $normalizedAllowed, true)) {
            return response()->json([
                'message' => 'Kamu tidak memiliki izin untuk mengakses fitur ini.',
                'code' => 'forbidden_role',
            ], 403);
        }

        return $next($request);
    }
}
