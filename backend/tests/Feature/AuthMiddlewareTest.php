<?php

namespace Tests\Feature;

use Firebase\JWT\JWT;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Route;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class AuthMiddlewareTest extends TestCase
{
    private string $privateKeyPem;

    /** @var array<string, mixed> */
    private array $jwksPayload;

    private string $kid = 'test-es256-kid-1';

    protected function setUp(): void
    {
        parent::setUp();

        Cache::flush();

        config()->set('services.supabase.url', 'https://example.supabase.co');
        config()->set('services.supabase.anon_key', 'sb_publishable_test');
        config()->set('services.supabase.service_role_key', 'sb_secret_test');

        $this->createBugarHubAuthTables();
        $this->generateEs256KeyPair();

        Route::middleware(['supabase.auth', 'role:admin'])->get('/api/_test/admin-only', function () {
            return response()->json(['ok' => true]);
        });
    }

    public function test_me_requires_bearer_token(): void
    {
        $this->getJson('/api/auth/me')
            ->assertStatus(401)
            ->assertJsonPath('code', 'missing_token');
    }

    public function test_me_accepts_valid_es256_supabase_jwt_via_jwks(): void
    {
        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
        ]);

        DB::table('profiles')->insert([
            'id' => 'user-member-1',
            'full_name' => 'Alya Prameswari',
            'email' => 'alya@example.com',
            'phone' => '08123456789',
            'avatar_url' => '',
            'role' => 'member',
            'status' => 'active',
        ]);

        $token = $this->issueEs256Token([
            'sub' => 'user-member-1',
            'email' => 'alya@example.com',
            'iss' => 'https://example.supabase.co/auth/v1',
            'exp' => time() + 3600,
            'app_metadata' => ['provider' => 'email'],
        ]);

        $this->withToken($token)
            ->getJson('/api/auth/me')
            ->assertOk()
            ->assertJsonPath('user.id', 'user-member-1')
            ->assertJsonPath('user.full_name', 'Alya Prameswari')
            ->assertJsonPath('user.role', 'member')
            ->assertJsonPath('user.status', 'active');
    }

    public function test_me_rejects_expired_token(): void
    {
        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
        ]);

        $token = $this->issueEs256Token([
            'sub' => 'user-member-1',
            'email' => 'alya@example.com',
            'iss' => 'https://example.supabase.co/auth/v1',
            'exp' => time() - 60,
        ]);

        $this->withToken($token)
            ->getJson('/api/auth/me')
            ->assertStatus(401)
            ->assertJsonPath('code', 'invalid_token');
    }

    public function test_me_rejects_inactive_account(): void
    {
        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
        ]);

        DB::table('profiles')->insert([
            'id' => 'user-inactive-1',
            'full_name' => 'Suspended User',
            'email' => 'suspended@example.com',
            'phone' => '',
            'avatar_url' => '',
            'role' => 'member',
            'status' => 'inactive',
        ]);

        $token = $this->issueEs256Token([
            'sub' => 'user-inactive-1',
            'email' => 'suspended@example.com',
            'iss' => 'https://example.supabase.co/auth/v1',
            'exp' => time() + 3600,
        ]);

        $this->withToken($token)
            ->getJson('/api/auth/me')
            ->assertStatus(403)
            ->assertJsonPath('code', 'account_inactive');
    }

    public function test_role_middleware_blocks_member_from_admin_route_and_allows_admin(): void
    {
        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
        ]);

        DB::table('profiles')->insert([
            [
                'id' => 'member-1',
                'full_name' => 'Member Biasa',
                'email' => 'member@example.com',
                'phone' => '',
                'avatar_url' => '',
                'role' => 'member',
                'status' => 'active',
            ],
            [
                'id' => 'admin-1',
                'full_name' => 'Super Admin',
                'email' => 'admin@example.com',
                'phone' => '',
                'avatar_url' => '',
                'role' => 'admin',
                'status' => 'active',
            ],
        ]);

        $memberToken = $this->issueEs256Token([
            'sub' => 'member-1',
            'email' => 'member@example.com',
            'iss' => 'https://example.supabase.co/auth/v1',
            'exp' => time() + 3600,
        ]);

        $adminToken = $this->issueEs256Token([
            'sub' => 'admin-1',
            'email' => 'admin@example.com',
            'iss' => 'https://example.supabase.co/auth/v1',
            'exp' => time() + 3600,
        ]);

        $this->withToken($memberToken)
            ->getJson('/api/_test/admin-only')
            ->assertStatus(403)
            ->assertJsonPath('code', 'forbidden_role');

        $this->withToken($adminToken)
            ->getJson('/api/_test/admin-only')
            ->assertOk()
            ->assertJsonPath('ok', true);
    }

    public function test_login_enforces_portal_role_restrictions(): void
    {
        DB::table('profiles')->insert([
            'id' => 'admin-user-1',
            'full_name' => 'Admin BugarHub',
            'email' => 'admin@bugarhub.id',
            'phone' => '',
            'avatar_url' => '',
            'role' => 'admin',
            'status' => 'active',
        ]);

        Http::fake([
            'https://example.supabase.co/auth/v1/token*' => Http::response([
                'access_token' => 'fake-access-token',
                'refresh_token' => 'fake-refresh-token',
                'token_type' => 'bearer',
                'expires_in' => 3600,
                'user' => [
                    'id' => 'admin-user-1',
                    'email' => 'admin@bugarhub.id',
                    'app_metadata' => ['provider' => 'email'],
                ],
            ], 200),
            'https://example.supabase.co/auth/v1/logout' => Http::response([], 204),
        ]);

        // Admin tidak boleh masuk lewat portal member
        $this->postJson('/api/auth/login', [
            'email' => 'admin@bugarhub.id',
            'password' => 'secret123',
            'portal' => 'member',
        ])
            ->assertStatus(403)
            ->assertJsonPath('code', 'portal_mismatch');

        // Admin boleh masuk lewat portal staff
        $this->postJson('/api/auth/login', [
            'email' => 'admin@bugarhub.id',
            'password' => 'secret123',
            'portal' => 'staff',
        ])
            ->assertOk()
            ->assertJsonPath('access_token', 'fake-access-token')
            ->assertJsonPath('user.role', 'admin');
    }

    public function test_register_validates_password_confirmation(): void
    {
        $this->postJson('/api/auth/register', [
            'full_name' => 'Budi Santoso',
            'email' => 'budi@example.com',
            'password' => 'password123',
            'password_confirmation' => 'tidak-sama',
        ])->assertStatus(422);
    }

    private function createBugarHubAuthTables(): void
    {
        Schema::dropIfExists('trainer_profiles');
        Schema::dropIfExists('profiles');

        Schema::create('profiles', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->string('full_name')->nullable();
            $table->string('email')->nullable();
            $table->string('phone')->nullable();
            $table->string('avatar_url')->nullable();
            $table->string('role')->default('member');
            $table->string('status')->default('active');
        });

        Schema::create('trainer_profiles', function (Blueprint $table): void {
            $table->string('user_id')->primary();
            $table->text('specializations')->nullable();
            $table->text('permitted_class_types')->nullable();
            $table->string('avatar_url')->nullable();
            $table->text('bio')->nullable();
            $table->integer('experience_years')->default(0);
            $table->float('rating')->nullable();
            $table->string('status')->default('active');
        });
    }

    private function generateEs256KeyPair(): void
    {
        $options = [
            'private_key_type' => OPENSSL_KEYTYPE_EC,
            'curve_name' => 'prime256v1',
        ];

        $opensslConfig = $this->resolveOpenSslConfigPath();
        if ($opensslConfig !== null) {
            $options['config'] = $opensslConfig;
        }

        $resource = openssl_pkey_new($options);
        $this->assertNotFalse($resource, 'Gagal membuat keypair EC P-256 untuk unit test.');

        openssl_pkey_export($resource, $privateKeyPem, null, $options);
        $details = openssl_pkey_get_details($resource);

        $this->privateKeyPem = $privateKeyPem;
        $this->jwksPayload = [
            'keys' => [
                [
                    'kty' => 'EC',
                    'crv' => 'P-256',
                    'alg' => 'ES256',
                    'use' => 'sig',
                    'kid' => $this->kid,
                    'x' => $this->base64UrlEncode(str_pad($details['ec']['x'], 32, "\0", STR_PAD_LEFT)),
                    'y' => $this->base64UrlEncode(str_pad($details['ec']['y'], 32, "\0", STR_PAD_LEFT)),
                ],
            ],
        ];
    }

    private function resolveOpenSslConfigPath(): ?string
    {
        $candidates = array_filter([
            getenv('OPENSSL_CONF') ?: null,
            dirname(PHP_BINARY).'/extras/ssl/openssl.cnf',
            'C:/xampp/php/extras/ssl/openssl.cnf',
        ]);

        foreach ($candidates as $path) {
            if (is_file($path)) {
                return $path;
            }
        }

        return null;
    }

    /**
     * @param  array<string, mixed>  $claims
     */
    private function issueEs256Token(array $claims): string
    {
        return JWT::encode($claims, $this->privateKeyPem, 'ES256', $this->kid);
    }

    private function base64UrlEncode(string $binary): string
    {
        return rtrim(strtr(base64_encode($binary), '+/', '-_'), '=');
    }
}
