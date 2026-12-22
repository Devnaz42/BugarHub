<?php

namespace Tests\Feature;

use Firebase\JWT\JWT;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Http\UploadedFile;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class MemberModuleTest extends TestCase
{
    private string $privateKeyPem;

    /** @var array<string, mixed> */
    private array $jwksPayload;

    private string $kid = 'member-test-es256-kid';

    private string $memberId = '11111111-1111-1111-1111-111111111111';

    private string $trainerId = '22222222-2222-2222-2222-222222222222';

    private string $classId = '33333333-3333-3333-3333-333333333333';

    protected function setUp(): void
    {
        parent::setUp();

        Cache::flush();

        config()->set('services.supabase.url', 'https://example.supabase.co');
        config()->set('services.supabase.anon_key', 'sb_publishable_test');
        config()->set('services.supabase.service_role_key', 'sb_secret_test');
        config()->set('services.supabase.avatar_bucket', 'avatars.');

        $this->createMemberSchema();
        $this->seedBaseRecords();
        $this->generateEs256KeyPair();
    }

    public function test_member_can_view_and_update_profile_and_avatar(): void
    {
        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
            'https://example.supabase.co/storage/v1/object/*' => Http::response(['Key' => 'avatars./ok.png'], 200),
        ]);

        $token = $this->memberToken();

        $this->withToken($token)
            ->getJson('/api/member/profile')
            ->assertOk()
            ->assertJsonPath('profile.name', 'Alya Prameswari')
            ->assertJsonPath('profile.phone', '0811111111');

        $this->withToken($token)
            ->patchJson('/api/member/profile', [
                'full_name' => 'Alya Baru',
                'phone' => '0822222222',
            ])
            ->assertOk()
            ->assertJsonPath('profile.name', 'Alya Baru')
            ->assertJsonPath('profile.phone', '0822222222');

        $file = UploadedFile::fake()->create('avatar.png', 100, 'image/png');

        $uploadResponse = $this->withToken($token)
            ->post('/api/member/profile/avatar', ['avatar' => $file], ['Accept' => 'application/json'])
            ->assertOk();

        $this->assertStringContainsString('/storage/v1/object/public/avatars./', (string) $uploadResponse->json('profile.avatarUrl'));

        $this->withToken($token)
            ->deleteJson('/api/member/profile/avatar')
            ->assertOk()
            ->assertJsonPath('profile.avatarUrl', '');
    }

    public function test_member_can_read_default_and_save_notification_settings(): void
    {
        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
        ]);

        $token = $this->memberToken();

        $this->withToken($token)
            ->getJson('/api/member/settings')
            ->assertOk()
            ->assertJsonPath('settings.classReminders', true)
            ->assertJsonPath('settings.workoutTips', false);

        $this->withToken($token)
            ->putJson('/api/member/settings', [
                'weeklyReport' => false,
                'classReminders' => true,
                'workoutTips' => true,
                'accountAlerts' => true,
            ])
            ->assertOk()
            ->assertJsonPath('settings.weeklyReport', false)
            ->assertJsonPath('settings.workoutTips', true);

        // Endpoint gabungan notifikasi member mengembalikan seluruh konteks dalam 1 request
        $this->withToken($token)
            ->getJson('/api/member/notifications/context')
            ->assertOk()
            ->assertJsonStructure(['userId', 'settings', 'reservations', 'publishedClasses', 'ptBookings', 'membershipData'])
            ->assertJsonPath('settings.workoutTips', true);
    }

    public function test_member_class_booking_and_cancellation_flow(): void
    {
        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
        ]);

        $token = $this->memberToken();

        // Daftar kelas tanpa membership aktif harus ditolak (403)
        $this->withToken($token)
            ->postJson("/api/member/classes/{$this->classId}/book")
            ->assertStatus(403)
            ->assertJsonPath('code', 'membership_required');

        // Aktifkan membership
        $this->grantActiveMembership();

        // Ambil daftar kelas
        $this->withToken($token)
            ->getJson('/api/member/classes')
            ->assertOk()
            ->assertJsonCount(1, 'classes')
            ->assertJsonPath('classes.0.title', 'Yoga Flow');

        // Booking kelas berhasil
        $bookResponse = $this->withToken($token)
            ->postJson("/api/member/classes/{$this->classId}/book")
            ->assertCreated()
            ->assertJsonPath('reservation.status', 'joined');

        $reservationId = (string) $bookResponse->json('reservation.id');
        $this->assertSame(1, (int) DB::table('classes')->where('id', $this->classId)->value('enrolled_count'));

        // Booking ulang kelas sama harus ditolak (409)
        $this->withToken($token)
            ->postJson("/api/member/classes/{$this->classId}/book")
            ->assertStatus(409)
            ->assertJsonPath('code', 'already_joined');

        // Batalkan reservasi -> kuota kembali 0
        $this->withToken($token)
            ->deleteJson("/api/member/class-reservations/{$reservationId}")
            ->assertOk();

        $this->assertSame(0, (int) DB::table('classes')->where('id', $this->classId)->value('enrolled_count'));
        $this->assertSame('cancelled', DB::table('class_reservations')->where('id', $reservationId)->value('status'));
    }

    public function test_member_pt_booking_slot_conflict_and_cancellation_request(): void
    {
        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
        ]);

        $token = $this->memberToken();
        $this->grantActiveMembership();

        $tomorrow = now('Asia/Makassar')->addDay()->format('Y-m-d');

        // Cek daftar trainer aktif
        $this->withToken($token)
            ->getJson('/api/member/trainers')
            ->assertOk()
            ->assertJsonCount(1, 'trainers')
            ->assertJsonPath('trainers.0.name', 'Coach Dimas');

        // Booking tanpa PT credit harus gagal (422)
        $this->withToken($token)
            ->postJson('/api/member/pt-bookings', [
                'trainer_id' => $this->trainerId,
                'booking_date' => $tomorrow,
                'start_time' => '10:00',
                'end_time' => '11:00',
            ])
            ->assertStatus(422)
            ->assertJsonPath('code', 'insufficient_pt_credits');

        // Beri 2 PT credits
        DB::table('member_entitlements')->insert([
            'member_id' => $this->memberId,
            'pt_credits' => 2,
        ]);

        // Booking PT berhasil & potong 1 credit
        $bookingResponse = $this->withToken($token)
            ->postJson('/api/member/pt-bookings', [
                'trainer_id' => $this->trainerId,
                'booking_date' => $tomorrow,
                'start_time' => '10:00',
                'end_time' => '11:00',
                'activity' => 'Strength Training',
            ])
            ->assertCreated()
            ->assertJsonPath('booking.status', 'confirmed');

        $bookingId = (string) $bookingResponse->json('booking.id');
        $this->assertSame(1, (int) DB::table('member_entitlements')->where('member_id', $this->memberId)->value('pt_credits'));

        // Slot bentrok ditolak (409)
        $this->withToken($token)
            ->postJson('/api/member/pt-bookings', [
                'trainer_id' => $this->trainerId,
                'booking_date' => $tomorrow,
                'start_time' => '10:00',
                'end_time' => '11:00',
            ])
            ->assertStatus(409)
            ->assertJsonPath('code', 'slot_conflict');

        // Booked slots menampilkan 10:00 - 11:00
        $this->withToken($token)
            ->getJson("/api/member/trainers/{$this->trainerId}/booked-slots?date={$tomorrow}")
            ->assertOk()
            ->assertJsonPath('booked_slots.0.start_time', '10:00');

        // Ajukan pembatalan PT booking
        $this->withToken($token)
            ->postJson("/api/member/pt-bookings/{$bookingId}/cancel-request", [
                'reason' => 'Berhalangan hadir mendadak',
            ])
            ->assertOk();

        $this->assertSame('cancellation_requested', DB::table('pt_bookings')->where('id', $bookingId)->value('status'));
        $this->assertSame('confirmed', DB::table('pt_bookings')->where('id', $bookingId)->value('previous_status'));
    }

    private function grantActiveMembership(): void
    {
        DB::table('membership_accounts')->insert([
            'id' => '44444444-4444-4444-4444-444444444444',
            'member_id' => $this->memberId,
            'plan_name' => 'Silver',
            'status' => 'active',
            'started_at' => now()->subDay()->toIso8601String(),
            'expires_at' => now()->addDays(29)->toIso8601String(),
        ]);
    }

    private function memberToken(): string
    {
        return JWT::encode([
            'sub' => $this->memberId,
            'email' => 'alya@example.com',
            'iss' => 'https://example.supabase.co/auth/v1',
            'exp' => time() + 3600,
        ], $this->privateKeyPem, 'ES256', $this->kid);
    }

    private function seedBaseRecords(): void
    {
        DB::table('profiles')->insert([
            [
                'id' => $this->memberId,
                'full_name' => 'Alya Prameswari',
                'email' => 'alya@example.com',
                'phone' => '0811111111',
                'avatar_url' => null,
                'role' => 'member',
                'status' => 'active',
            ],
            [
                'id' => $this->trainerId,
                'full_name' => 'Coach Dimas',
                'email' => 'dimas@bugarhub.id',
                'phone' => '0899999999',
                'avatar_url' => null,
                'role' => 'trainer',
                'status' => 'active',
            ],
        ]);

        DB::table('trainer_profiles')->insert([
            'user_id' => $this->trainerId,
            'specializations' => '{Strength,HIIT}',
            'permitted_class_types' => '{Yoga,HIIT}',
            'avatar_url' => null,
            'bio' => 'Certified PT',
            'experience_years' => 5,
            'rating' => 4.9,
            'status' => 'active',
        ]);

        $tomorrow = now('Asia/Makassar')->addDay()->format('Y-m-d');

        DB::table('classes')->insert([
            'id' => $this->classId,
            'title' => 'Yoga Flow',
            'class_type' => 'Yoga',
            'description' => 'Morning flow',
            'trainer_id' => $this->trainerId,
            'class_date' => $tomorrow,
            'start_time' => '09:00:00',
            'end_time' => '10:00:00',
            'location' => 'Studio A',
            'capacity' => 10,
            'enrolled_count' => 0,
            'status' => 'published',
            'created_by' => $this->trainerId,
            'created_at' => now()->toIso8601String(),
            'updated_at' => now()->toIso8601String(),
        ]);
    }

    private function createMemberSchema(): void
    {
        foreach ([
            'pt_bookings',
            'member_entitlements',
            'membership_accounts',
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
            $table->string('status')->default('published');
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

        Schema::create('membership_accounts', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->string('member_id');
            $table->string('plan_name')->nullable();
            $table->string('status')->default('active');
            $table->string('started_at')->nullable();
            $table->string('expires_at')->nullable();
        });

        Schema::create('member_entitlements', function (Blueprint $table): void {
            $table->string('member_id')->primary();
            $table->integer('pt_credits')->default(0);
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
