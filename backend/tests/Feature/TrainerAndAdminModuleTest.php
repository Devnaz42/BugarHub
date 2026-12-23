<?php

namespace Tests\Feature;

use Firebase\JWT\JWT;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class TrainerAndAdminModuleTest extends TestCase
{
    private string $privateKeyPem;

    /** @var array<string, mixed> */
    private array $jwksPayload;

    private string $kid = 'staff-test-kid';

    private string $adminId = 'aaaa1111-1111-1111-1111-111111111111';

    private string $trainerId = 'bbbb2222-2222-2222-2222-222222222222';

    private string $memberId = 'cccc3333-3333-3333-3333-333333333333';

    protected function setUp(): void
    {
        parent::setUp();

        Cache::flush();

        config()->set('services.supabase.url', 'https://example.supabase.co');
        config()->set('services.supabase.anon_key', 'sb_publishable_test');
        config()->set('services.supabase.service_role_key', 'sb_secret_test');

        $this->createFullSchema();
        $this->seedUsers();
        $this->generateEs256KeyPair();
    }

    public function test_trainer_class_creation_and_admin_publish_flow(): void
    {
        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
        ]);

        $trainerToken = $this->tokenFor($this->trainerId, 'trainer@bugarhub.id');
        $adminToken = $this->tokenFor($this->adminId, 'admin@bugarhub.id');

        // Trainer tidak boleh akses endpoint admin
        $this->withToken($trainerToken)->getJson('/api/admin/dashboard')->assertStatus(403);

        $tomorrow = now('Asia/Makassar')->addDay()->format('Y-m-d');

        // Trainer buat kelas -> otomatis status draft
        $createRes = $this->withToken($trainerToken)
            ->postJson('/api/trainer/classes', [
                'title' => 'Core Strength',
                'category' => 'Strength',
                'date' => $tomorrow,
                'startTime' => '08:00',
                'endTime' => '09:00',
                'room' => 'Studio B',
                'capacity' => 15,
            ])
            ->assertCreated()
            ->assertJsonPath('class.status', 'draft');

        $classId = (string) $createRes->json('class.id');

        // Admin publikasikan kelas
        $this->withToken($adminToken)
            ->patchJson("/api/admin/classes/{$classId}/status", ['status' => 'published'])
            ->assertOk()
            ->assertJsonPath('status', 'published');

        $this->assertSame('published', DB::table('classes')->where('id', $classId)->value('status'));
    }

    public function test_trainer_permission_and_profile_change_requests_resolved_by_admin(): void
    {
        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
            'https://example.supabase.co/auth/v1/admin/users/*' => Http::response(['id' => $this->trainerId], 200),
        ]);

        $trainerToken = $this->tokenFor($this->trainerId, 'trainer@bugarhub.id');
        $adminToken = $this->tokenFor($this->adminId, 'admin@bugarhub.id');

        // Trainer ajukan izin kelas Pilates
        $permRes = $this->withToken($trainerToken)
            ->postJson('/api/trainer/requests/class-permission', ['category' => 'Pilates'])
            ->assertCreated();
        $permReqId = (string) $permRes->json('request.id');

        // Ajukan duplikat pending -> 409
        $this->withToken($trainerToken)
            ->postJson('/api/trainer/requests/class-permission', ['category' => 'pilates'])
            ->assertStatus(409);

        // Admin setujui -> permitted_class_types bertambah Pilates
        $this->withToken($adminToken)
            ->postJson("/api/admin/trainer-requests/{$permReqId}/resolve", ['decision' => 'approved'])
            ->assertOk();

        $allowed = json_decode((string) DB::table('trainer_profiles')->where('user_id', $this->trainerId)->value('permitted_class_types'), true);
        $this->assertContains('Pilates', $allowed);

        // Trainer ajukan perubahan profil
        $profRes = $this->withToken($trainerToken)
            ->postJson('/api/trainer/requests/profile-change', [
                'name' => 'Coach Dimas Pro',
                'email' => 'dimas.pro@bugarhub.id',
                'phone' => '081299998888',
                'bio' => 'Bio baru',
            ])
            ->assertCreated();
        $profReqId = (string) $profRes->json('request.id');

        // Admin setujui -> profiles & trainer_profiles terbarui
        $this->withToken($adminToken)
            ->postJson("/api/admin/trainer-requests/{$profReqId}/resolve", ['decision' => 'approved'])
            ->assertOk();

        $this->assertSame('Coach Dimas Pro', DB::table('profiles')->where('id', $this->trainerId)->value('full_name'));
        $this->assertSame('dimas.pro@bugarhub.id', DB::table('profiles')->where('id', $this->trainerId)->value('email'));
        $this->assertSame('Bio baru', DB::table('trainer_profiles')->where('user_id', $this->trainerId)->value('bio'));
    }

    public function test_trainer_pt_completion_guard_and_admin_pt_cancellation_refund(): void
    {
        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
        ]);

        $trainerToken = $this->tokenFor($this->trainerId, 'trainer@bugarhub.id');
        $adminToken = $this->tokenFor($this->adminId, 'admin@bugarhub.id');

        $yesterday = now('Asia/Makassar')->subDay()->format('Y-m-d');
        $tomorrow = now('Asia/Makassar')->addDay()->format('Y-m-d');

        DB::table('member_entitlements')->insert([
            'member_id' => $this->memberId,
            'pt_credits' => 1,
        ]);

        DB::table('pt_bookings')->insert([
            [
                'id' => 'pt-future-1',
                'member_id' => $this->memberId,
                'trainer_id' => $this->trainerId,
                'booking_date' => $tomorrow,
                'start_time' => '10:00:00',
                'end_time' => '11:00:00',
                'activity' => 'PT Future',
                'location' => 'Gym',
                'status' => 'confirmed',
                'pt_credit_charged' => true,
                'refund_processed' => false,
                'created_at' => now()->toIso8601String(),
            ],
            [
                'id' => 'pt-past-1',
                'member_id' => $this->memberId,
                'trainer_id' => $this->trainerId,
                'booking_date' => $yesterday,
                'start_time' => '10:00:00',
                'end_time' => '11:00:00',
                'activity' => 'PT Past',
                'location' => 'Gym',
                'status' => 'confirmed',
                'pt_credit_charged' => true,
                'refund_processed' => false,
                'created_at' => now()->subDays(2)->toIso8601String(),
            ],
            [
                'id' => 'pt-cancel-1',
                'member_id' => $this->memberId,
                'trainer_id' => $this->trainerId,
                'booking_date' => $tomorrow,
                'start_time' => '14:00:00',
                'end_time' => '15:00:00',
                'activity' => 'PT Cancel',
                'location' => 'Gym',
                'status' => 'cancellation_requested',
                'pt_credit_charged' => true,
                'refund_processed' => false,
                'created_at' => now()->toIso8601String(),
            ],
        ]);

        // Sesi masa depan tidak boleh ditandai selesai (422)
        $this->withToken($trainerToken)
            ->postJson('/api/trainer/pt-bookings/pt-future-1/complete')
            ->assertStatus(422)
            ->assertJsonPath('code', 'session_not_ended');

        // Sesi yang sudah berakhir boleh ditandai selesai (200)
        $this->withToken($trainerToken)
            ->postJson('/api/trainer/pt-bookings/pt-past-1/complete')
            ->assertOk();
        $this->assertSame('completed', DB::table('pt_bookings')->where('id', 'pt-past-1')->value('status'));

        // Admin setujui pembatalan PT -> status cancelled & pt_credits bertambah 1 (1 -> 2)
        $this->withToken($adminToken)
            ->postJson('/api/admin/pt-cancellations/pt-cancel-1/resolve', ['decision' => 'approve'])
            ->assertOk();

        $this->assertSame('cancelled', DB::table('pt_bookings')->where('id', 'pt-cancel-1')->value('status'));
        $this->assertSame(2, (int) DB::table('member_entitlements')->where('member_id', $this->memberId)->value('pt_credits'));
    }

    public function test_admin_create_trainer_dashboard_and_sales_report(): void
    {
        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
            'https://example.supabase.co/auth/v1/admin/users' => Http::response([
                'id' => 'dddd4444-4444-4444-4444-444444444444',
                'email' => 'baru@bugarhub.id',
            ], 200),
            'https://example.supabase.co/auth/v1/admin/users/*' => Http::response([], 200),
        ]);

        $adminToken = $this->tokenFor($this->adminId, 'admin@bugarhub.id');

        $this->withToken($adminToken)
            ->postJson('/api/admin/trainers', [
                'email' => 'baru@bugarhub.id',
                'password' => 'Password123!',
                'fullName' => 'Coach Baru',
                'phone' => '0812000000',
                'bio' => 'Yoga Specialist',
                'experienceYears' => 3,
                'specializations' => ['Yoga'],
            ])
            ->assertCreated()
            ->assertJsonPath('userId', 'dddd4444-4444-4444-4444-444444444444');

        // Dashboard & sales report mengembalikan struktur lengkap
        $this->withToken($adminToken)
            ->getJson('/api/admin/dashboard')
            ->assertOk()
            ->assertJsonPath('totalMembers', 1)
            ->assertJsonPath('activeTrainers', 2);

        $this->withToken($adminToken)
            ->getJson('/api/admin/reports/sales')
            ->assertOk()
            ->assertJsonStructure(['months', 'salesRows', 'totalRevenue', 'periodLabel']);
    }

    public function test_search_filtering_and_pagination_on_members_classes_and_trainers(): void
    {
        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
        ]);

        $adminToken = $this->tokenFor($this->adminId, 'admin@bugarhub.id');
        $memberToken = $this->tokenFor($this->memberId, 'member@bugarhub.id');

        DB::table('profiles')->insert([
            [
                'id' => 'mem-extra-1',
                'full_name' => 'Budi Santoso',
                'email' => 'budi@bugarhub.id',
                'phone' => '0831111111',
                'role' => 'member',
                'status' => 'active',
                'created_at' => now()->toIso8601String(),
            ],
            [
                'id' => 'mem-extra-2',
                'full_name' => 'Citra Dewi',
                'email' => 'citra@bugarhub.id',
                'phone' => '0832222222',
                'role' => 'member',
                'status' => 'suspended',
                'created_at' => now()->toIso8601String(),
            ],
        ]);

        DB::table('member_entitlements')->insert([
            'member_id' => 'mem-extra-1',
            'pt_credits' => 5,
        ]);

        $tomorrow = now('Asia/Makassar')->addDay()->format('Y-m-d');
        DB::table('classes')->insert([
            [
                'id' => 'cls-1',
                'title' => 'Morning Yoga Flow',
                'class_type' => 'Yoga',
                'trainer_id' => $this->trainerId,
                'class_date' => $tomorrow,
                'start_time' => '08:00:00',
                'end_time' => '09:00:00',
                'location' => 'Studio A',
                'capacity' => 12,
                'enrolled_count' => 2,
                'status' => 'published',
            ],
            [
                'id' => 'cls-2',
                'title' => 'HIIT Cardio Burn',
                'class_type' => 'HIIT',
                'trainer_id' => $this->trainerId,
                'class_date' => $tomorrow,
                'start_time' => '10:00:00',
                'end_time' => '11:00:00',
                'location' => 'Studio B',
                'capacity' => 15,
                'enrolled_count' => 3,
                'status' => 'published',
            ],
            [
                'id' => 'cls-3',
                'title' => 'Draft Strength Lab',
                'class_type' => 'Strength',
                'trainer_id' => $this->trainerId,
                'class_date' => $tomorrow,
                'start_time' => '14:00:00',
                'end_time' => '15:00:00',
                'location' => 'Studio C',
                'capacity' => 10,
                'enrolled_count' => 0,
                'status' => 'draft',
            ],
        ]);

        // Search + status filter + ptCredits on /api/admin/members
        $this->withToken($adminToken)
            ->getJson('/api/admin/members?search=budi&status=active')
            ->assertOk()
            ->assertJsonPath('meta.total', 1)
            ->assertJsonPath('members.0.name', 'Budi Santoso')
            ->assertJsonPath('members.0.ptCredits', 5);

        // Pagination on /api/admin/members
        $this->withToken($adminToken)
            ->getJson('/api/admin/members?page=2&per_page=2')
            ->assertOk()
            ->assertJsonPath('meta.total', 3)
            ->assertJsonPath('meta.current_page', 2)
            ->assertJsonPath('meta.per_page', 2)
            ->assertJsonPath('meta.last_page', 2)
            ->assertJsonCount(1, 'members');

        // Filter + pagination on /api/admin/classes
        $this->withToken($adminToken)
            ->getJson('/api/admin/classes?status=published&page=1&per_page=1')
            ->assertOk()
            ->assertJsonPath('meta.total', 2)
            ->assertJsonPath('meta.last_page', 2)
            ->assertJsonCount(1, 'classes');

        // Search + class_type filter on /api/member/classes
        $this->withToken($memberToken)
            ->getJson('/api/member/classes?search=yoga&class_type=Yoga')
            ->assertOk()
            ->assertJsonPath('meta.total', 1)
            ->assertJsonPath('classes.0.title', 'Morning Yoga Flow');

        // Search + pagination on /api/admin/trainers
        $this->withToken($adminToken)
            ->getJson('/api/admin/trainers?search=dimas&page=1&per_page=5')
            ->assertOk()
            ->assertJsonPath('meta.total', 1)
            ->assertJsonPath('trainers.0.name', 'Coach Dimas');
    }

    private function tokenFor(string $userId, string $email): string
    {
        return JWT::encode([
            'sub' => $userId,
            'email' => $email,
            'iss' => 'https://example.supabase.co/auth/v1',
            'exp' => time() + 3600,
        ], $this->privateKeyPem, 'ES256', $this->kid);
    }

    private function seedUsers(): void
    {
        DB::table('profiles')->insert([
            [
                'id' => $this->adminId,
                'full_name' => 'Admin Utama',
                'email' => 'admin@bugarhub.id',
                'phone' => '0810000000',
                'avatar_url' => null,
                'role' => 'admin',
                'status' => 'active',
                'created_at' => now()->toIso8601String(),
            ],
            [
                'id' => $this->trainerId,
                'full_name' => 'Coach Dimas',
                'email' => 'trainer@bugarhub.id',
                'phone' => '0820000000',
                'avatar_url' => null,
                'role' => 'trainer',
                'status' => 'active',
                'created_at' => now()->toIso8601String(),
            ],
            [
                'id' => $this->memberId,
                'full_name' => 'Alya Member',
                'email' => 'member@bugarhub.id',
                'phone' => '0830000000',
                'avatar_url' => null,
                'role' => 'member',
                'status' => 'active',
                'created_at' => now()->toIso8601String(),
            ],
        ]);

        DB::table('trainer_profiles')->insert([
            'user_id' => $this->trainerId,
            'specializations' => json_encode(['Strength']),
            'permitted_class_types' => json_encode(['Strength']),
            'avatar_url' => null,
            'bio' => 'Bio awal',
            'experience_years' => 4,
            'rating' => 4.8,
            'status' => 'active',
        ]);
    }

    private function createFullSchema(): void
    {
        foreach ([
            'trainer_admin_requests',
            'membership_order_items',
            'membership_orders',
            'membership_accounts',
            'member_entitlements',
            'pt_bookings',
            'class_reservations',
            'classes',
            'user_settings',
            'trainer_profiles',
            'profiles',
        ] as $table) {
            Schema::dropIfExists($table);
        }

        Schema::create('profiles', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->string('full_name')->nullable();
            $table->string('email')->nullable();
            $table->string('phone')->nullable();
            $table->string('avatar_url')->nullable();
            $table->string('role')->default('member');
            $table->string('status')->default('active');
            $table->string('created_at')->nullable();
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

        Schema::create('user_settings', function (Blueprint $table): void {
            $table->string('user_id')->primary();
            $table->boolean('weekly_report')->default(true);
            $table->boolean('class_reminders')->default(true);
            $table->boolean('workout_tips')->default(false);
            $table->boolean('account_alerts')->default(true);
            $table->string('created_at')->nullable();
            $table->string('updated_at')->nullable();
        });

        Schema::create('classes', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->string('title');
            $table->string('class_type');
            $table->text('description')->nullable();
            $table->string('trainer_id');
            $table->string('class_date');
            $table->string('start_time');
            $table->string('end_time');
            $table->string('location')->nullable();
            $table->integer('capacity');
            $table->integer('enrolled_count')->default(0);
            $table->string('status')->default('draft');
            $table->string('created_by')->nullable();
            $table->string('created_at')->nullable();
            $table->string('updated_at')->nullable();
        });

        Schema::create('class_reservations', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->string('class_id');
            $table->string('member_id');
            $table->string('trainer_id');
            $table->string('status')->default('joined');
            $table->string('joined_at')->nullable();
            $table->string('cancelled_at')->nullable();
        });

        Schema::create('pt_bookings', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->string('member_id');
            $table->string('trainer_id');
            $table->string('booking_date');
            $table->string('start_time');
            $table->string('end_time');
            $table->string('activity')->nullable();
            $table->string('location')->nullable();
            $table->text('note')->nullable();
            $table->string('status')->default('confirmed');
            $table->string('previous_status')->nullable();
            $table->text('cancellation_reason')->nullable();
            $table->boolean('pt_credit_charged')->default(true);
            $table->boolean('refund_processed')->default(false);
            $table->string('created_at')->nullable();
        });

        Schema::create('member_entitlements', function (Blueprint $table): void {
            $table->string('member_id')->primary();
            $table->integer('pt_credits')->default(0);
        });

        Schema::create('membership_accounts', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->string('member_id');
            $table->string('plan_id')->nullable();
            $table->string('plan_name')->nullable();
            $table->string('status')->default('active');
            $table->string('started_at')->nullable();
            $table->string('expires_at')->nullable();
            $table->string('created_at')->nullable();
        });

        Schema::create('membership_orders', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->string('member_id');
            $table->decimal('subtotal', 12, 2);
            $table->decimal('discount', 12, 2)->default(0);
            $table->decimal('total', 12, 2);
            $table->string('payment_status')->default('pending');
            $table->string('order_status')->default('pending');
            $table->string('created_at')->nullable();
        });

        Schema::create('membership_order_items', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->string('order_id');
            $table->string('item_type');
            $table->string('item_name');
            $table->integer('quantity')->default(1);
            $table->decimal('unit_price', 12, 2);
            $table->decimal('line_total', 12, 2);
        });

        Schema::create('trainer_admin_requests', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->string('trainer_id');
            $table->string('request_type');
            $table->string('category')->nullable();
            $table->text('payload')->nullable();
            $table->string('status')->default('pending');
            $table->string('requested_at')->nullable();
            $table->string('reviewed_at')->nullable();
            $table->string('reviewed_by')->nullable();
            $table->text('resolution_note')->nullable();
        });
    }

    private function generateEs256KeyPair(): void
    {
        $options = [
            'private_key_type' => OPENSSL_KEYTYPE_EC,
            'curve_name' => 'prime256v1',
        ];

        $candidates = array_filter([
            getenv('OPENSSL_CONF') ?: null,
            dirname(PHP_BINARY).'/extras/ssl/openssl.cnf',
            'C:/xampp/php/extras/ssl/openssl.cnf',
        ]);

        foreach ($candidates as $path) {
            if (is_file($path)) {
                $options['config'] = $path;
                break;
            }
        }

        $resource = openssl_pkey_new($options);
        $this->assertNotFalse($resource);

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
                    'x' => rtrim(strtr(base64_encode(str_pad($details['ec']['x'], 32, "\0", STR_PAD_LEFT)), '+/', '-_'), '='),
                    'y' => rtrim(strtr(base64_encode(str_pad($details['ec']['y'], 32, "\0", STR_PAD_LEFT)), '+/', '-_'), '='),
                ],
            ],
        ];
    }
}
