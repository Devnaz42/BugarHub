<?php

namespace Tests\Feature;

use Tests\TestCase;

class HealthEndpointTest extends TestCase
{
    public function test_api_health_endpoint_returns_ok_json(): void
    {
        $response = $this->getJson('/api/health');

        $response
            ->assertOk()
            ->assertJsonStructure([
                'status',
                'app',
                'timestamp',
                'database' => [
                    'connection',
                    'connected',
                    'latency_ms',
                ],
                'integrations' => [
                    'supabase_url_configured',
                    'supabase_jwt_configured',
                    'midtrans_configured',
                    'midtrans_production',
                ],
            ])
            ->assertJsonPath('status', 'ok')
            ->assertJsonPath('database.connected', true);
    }
}
