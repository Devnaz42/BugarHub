<?php

namespace App\Http\Controllers\Api;

use App\Http\Controllers\Controller;
use Illuminate\Http\JsonResponse;
use Illuminate\Support\Facades\DB;
use Throwable;

class HealthController extends Controller
{
    public function __invoke(): JsonResponse
    {
        $connection = (string) config('database.default');
        $dbConnected = false;
        $latencyMs = null;
        $schemaReady = null;
        $dbError = null;

        $startedAt = microtime(true);

        try {
            DB::connection($connection)->select('SELECT 1');
            $dbConnected = true;
            $latencyMs = (int) round((microtime(true) - $startedAt) * 1000);

            if ($connection === 'pgsql') {
                $row = DB::connection($connection)->selectOne(
                    "SELECT to_regclass('public.profiles') AS profiles_table"
                );
                $schemaReady = $row !== null && $row->profiles_table !== null;
            }
        } catch (Throwable $e) {
            $dbError = app()->hasDebugModeEnabled()
                ? $e->getMessage()
                : 'Database connection failed.';
        }

        $statusCode = $dbConnected ? 200 : 503;

        return response()->json([
            'status' => $dbConnected ? 'ok' : 'degraded',
            'app' => config('app.name'),
            'timestamp' => now()->toIso8601String(),
            'database' => array_filter([
                'connection' => $connection,
                'connected' => $dbConnected,
                'latency_ms' => $latencyMs,
                'bugarhub_schema_detected' => $schemaReady,
                'error' => $dbError,
            ], static fn ($value) => $value !== null),
            'integrations' => [
                'supabase_url_configured' => filled(config('services.supabase.url')),
                'supabase_anon_key_configured' => filled(config('services.supabase.anon_key')),
                'supabase_secret_key_configured' => filled(config('services.supabase.service_role_key')),
                'supabase_jwks_enabled' => filled(config('services.supabase.url')),
                'midtrans_configured' => filled(config('services.midtrans.server_key')),
                'midtrans_production' => (bool) config('services.midtrans.is_production'),
            ],
        ], $statusCode);
    }
}
