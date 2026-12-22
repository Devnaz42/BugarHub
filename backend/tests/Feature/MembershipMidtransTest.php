<?php

namespace Tests\Feature;

use Carbon\CarbonImmutable;
use Firebase\JWT\JWT;
use Illuminate\Database\Schema\Blueprint;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Http;
use Illuminate\Support\Facades\Schema;
use Tests\TestCase;

class MembershipMidtransTest extends TestCase
{
    private string $privateKeyPem;

    /** @var array<string, mixed> */
    private array $jwksPayload;

    private string $kid = 'midtrans-test-kid';

    private string $memberId = '11111111-1111-1111-1111-111111111111';

    private string $silverPlanId = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

    private string $tokenPackId = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

    private string $serverKey = 'SB-Mid-server-test-secret-key';

    protected function setUp(): void
    {
        parent::setUp();

        Cache::flush();

        config()->set('services.supabase.url', 'https://example.supabase.co');
        config()->set('services.supabase.anon_key', 'sb_publishable_test');
        config()->set('services.supabase.service_role_key', 'sb_secret_test');
        config()->set('services.midtrans.server_key', $this->serverKey);
        config()->set('services.midtrans.signature_key', '');
        config()->set('services.midtrans.is_production', false);

        $this->createMembershipSchema();
        $this->seedCatalogAndMember();
        $this->generateEs256KeyPair();
    }

    public function test_catalog_and_order_creation_rules(): void
    {
        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
        ]);

        // Katalog publik
        $this->getJson('/api/membership/catalog')
            ->assertOk()
            ->assertJsonPath('membershipPlans.0.name', 'Silver Monthly')
            ->assertJsonPath('membershipPlans.0.bonusTokens', 2)
            ->assertJsonPath('ptTokenPacks.0.tokens', 5);

        $token = $this->memberToken();

        // Beli token saja tanpa membership aktif -> 403
        $this->withToken($token)
            ->postJson('/api/member/membership/orders', [
                'item_type' => 'pt_tokens',
                'token_package_id' => $this->tokenPackId,
                'quantity' => 1,
                'payment_method' => 'qris',
            ])
            ->assertStatus(403)
            ->assertJsonPath('code', 'membership_required');

        // Beli membership + token pack -> 201 dengan total dari database (350000 + 400000 = 750000)
        $orderRes = $this->withToken($token)
            ->postJson('/api/member/membership/orders', [
                'item_type' => 'membership_and_tokens',
                'membership_plan_id' => $this->silverPlanId,
                'token_package_id' => $this->tokenPackId,
                'quantity' => 1,
                'payment_method' => 'qris',
            ])
            ->assertCreated()
            ->assertJsonPath('order.total', 750000);

        $orderId = (string) $orderRes->json('order.orderId');

        // Cek pending order
        $this->withToken($token)
            ->getJson('/api/member/membership/orders/pending')
            ->assertOk()
            ->assertJsonPath('pending_order.id', $orderId)
            ->assertJsonPath('pending_order.paymentMethod', 'QRIS');
    }

    public function test_charge_reuse_channel_switch_and_webhook_settlement_idempotency(): void
    {
        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
            'https://api.sandbox.midtrans.com/v2/charge' => Http::sequence()
                ->push([
                    'status_code' => '201',
                    'transaction_id' => 'tx-qris-001',
                    'qr_string' => '000201010212QRIS',
                    'actions' => [
                        ['name' => 'generate-qr-code', 'url' => 'https://api.sandbox.midtrans.com/qr/001.png'],
                    ],
                ], 200)
                ->push([
                    'status_code' => '201',
                    'transaction_id' => 'tx-bca-002',
                    'va_numbers' => [
                        ['bank' => 'bca', 'va_number' => '12345678901'],
                    ],
                ], 200),
            'https://api.sandbox.midtrans.com/v2/*/cancel' => Http::response([
                'status_code' => '200',
                'transaction_status' => 'cancel',
            ], 200),
        ]);

        $token = $this->memberToken();

        $orderId = (string) $this->withToken($token)
            ->postJson('/api/member/membership/orders', [
                'item_type' => 'membership_and_tokens',
                'membership_plan_id' => $this->silverPlanId,
                'token_package_id' => $this->tokenPackId,
                'quantity' => 1,
                'payment_method' => 'qris',
            ])
            ->assertCreated()
            ->json('order.orderId');

        // Charge QRIS pertama
        $charge1 = $this->withToken($token)
            ->postJson('/api/member/payments/midtrans/charge', [
                'orderId' => $orderId,
                'channel' => 'qris',
            ])
            ->assertOk()
            ->assertJsonPath('reused', false)
            ->assertJsonPath('qrUrl', 'https://api.sandbox.midtrans.com/qr/001.png');

        $firstMidtransId = (string) $charge1->json('midtransOrderId');

        // Charge QRIS kedua -> pakai instruksi cache (reused = true)
        $this->withToken($token)
            ->postJson('/api/member/payments/midtrans/charge', [
                'orderId' => $orderId,
                'channel' => 'qris',
            ])
            ->assertOk()
            ->assertJsonPath('reused', true)
            ->assertJsonPath('midtransOrderId', $firstMidtransId);

        // Ganti channel ke BCA VA -> batalkan QRIS lama lalu charge BCA
        $charge2 = $this->withToken($token)
            ->postJson('/api/member/payments/midtrans/charge', [
                'orderId' => $orderId,
                'channel' => 'bca',
            ])
            ->assertOk()
            ->assertJsonPath('reused', false)
            ->assertJsonPath('vaNumber', '12345678901');

        $bcaMidtransOrderId = (string) $charge2->json('midtransOrderId');

        // Webhook settlement dengan SHA-512 signature valid
        $grossAmount = '750000.00';
        $signature = hash('sha512', $bcaMidtransOrderId.'200'.$grossAmount.$this->serverKey);

        $webhookPayload = [
            'order_id' => $bcaMidtransOrderId,
            'status_code' => '200',
            'gross_amount' => $grossAmount,
            'signature_key' => $signature,
            'transaction_status' => 'settlement',
            'transaction_id' => 'tx-bca-002',
        ];

        $this->postJson('/api/webhooks/midtrans', $webhookPayload)
            ->assertOk()
            ->assertJsonPath('status', 'paid');

        // Membership aktif & token = 2 bonus + 5 paket = 7
        $this->assertSame('paid', DB::table('membership_orders')->where('id', $orderId)->value('payment_status'));
        $this->assertSame(7, (int) DB::table('member_entitlements')->where('member_id', $this->memberId)->value('pt_credits'));
        $this->assertSame(1, DB::table('membership_accounts')->where('member_id', $this->memberId)->count());
        $this->assertSame(1, DB::table('notifications')->where('recipient_user_id', $this->memberId)->count());

        // Replay webhook yang sama -> idempoten, token tetap 7 (tidak dobel!)
        $this->postJson('/api/webhooks/midtrans', $webhookPayload)
            ->assertOk()
            ->assertJsonPath('status', 'paid');

        $this->assertSame(7, (int) DB::table('member_entitlements')->where('member_id', $this->memberId)->value('pt_credits'));
        $this->assertSame(1, DB::table('membership_accounts')->where('member_id', $this->memberId)->count());
    }

    public function test_webhook_rejects_invalid_signature_and_protects_channel_switch_lock(): void
    {
        Http::fake([
            'https://api.sandbox.midtrans.com/v2/*/status' => Http::response([], 404),
        ]);

        // Signature palsu & status check gagal -> 403
        $this->postJson('/api/webhooks/midtrans', [
            'order_id' => 'unknown-order',
            'status_code' => '200',
            'gross_amount' => '350000.00',
            'signature_key' => 'forged-signature',
            'transaction_status' => 'settlement',
        ])->assertStatus(403);

        // Order sedang ganti channel (payment_charge_in_progress_at aktif) -> webhook cancel harus diabaikan!
        $midtransId = 'switching-order-1';
        DB::table('membership_orders')->insert([
            'id' => '99999999-9999-9999-9999-999999999999',
            'member_id' => $this->memberId,
            'subtotal' => 350000,
            'discount' => 0,
            'total' => 350000,
            'payment_method' => 'virtual_account',
            'payment_status' => 'pending',
            'order_status' => 'pending',
            'midtrans_order_id' => $midtransId,
            'payment_charge_in_progress_at' => now()->toIso8601String(),
            'expires_at' => now()->addMinutes(10)->toIso8601String(),
            'created_at' => now()->toIso8601String(),
            'updated_at' => now()->toIso8601String(),
        ]);

        $sig = hash('sha512', $midtransId.'200'.'350000.00'.$this->serverKey);

        $this->postJson('/api/webhooks/midtrans', [
            'order_id' => $midtransId,
            'status_code' => '200',
            'gross_amount' => '350000.00',
            'signature_key' => $sig,
            'transaction_status' => 'cancel',
        ])
            ->assertOk()
            ->assertJsonPath('ignored', 'charge_switch_in_progress');

        $this->assertSame('pending', DB::table('membership_orders')->where('midtrans_order_id', $midtransId)->value('payment_status'));
    }

    public function test_renewal_extends_from_existing_active_membership_expiry(): void
    {
        $existingExpiry = CarbonImmutable::create(2027, 1, 15, 10, 0, 0, 'Asia/Makassar');

        DB::table('membership_accounts')->insert([
            'id' => '55555555-5555-5555-5555-555555555555',
            'member_id' => $this->memberId,
            'plan_id' => $this->silverPlanId,
            'plan_name' => 'Silver Monthly',
            'status' => 'active',
            'started_at' => now()->subDays(5)->toIso8601String(),
            'expires_at' => $existingExpiry->utc()->toIso8601String(),
            'created_at' => now()->subDays(5)->toIso8601String(),
        ]);

        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
            'https://api.sandbox.midtrans.com/v2/*/status' => Http::response([
                'status_code' => '200',
                'transaction_status' => 'settlement',
                'transaction_id' => 'tx-renew-1',
                'gross_amount' => '350000.00',
            ], 200),
        ]);

        $token = $this->memberToken();

        $orderId = (string) $this->withToken($token)
            ->postJson('/api/member/membership/orders', [
                'item_type' => 'membership',
                'membership_plan_id' => $this->silverPlanId,
                'quantity' => 1,
                'payment_method' => 'qris',
            ])
            ->assertCreated()
            ->json('order.orderId');

        DB::table('membership_orders')
            ->where('id', $orderId)
            ->update(['midtrans_order_id' => 'renew-midtrans-1']);

        // Sync status pembayaran lunas
        $this->withToken($token)
            ->postJson('/api/member/payments/midtrans/sync', ['orderId' => $orderId])
            ->assertOk()
            ->assertJsonPath('synced', true)
            ->assertJsonPath('paymentStatus', 'paid');

        // Tanggal berakhir baru harus 15 Feb 2027 (1 bulan kalender dari 15 Jan 2027)
        $latestExpiry = DB::table('membership_accounts')
            ->where('source_order_id', $orderId)
            ->value('expires_at');

        $expectedExpiry = $existingExpiry->addMonthsNoOverflow(1);
        $this->assertSame(
            $expectedExpiry->format('Y-m-d H:i'),
            CarbonImmutable::parse((string) $latestExpiry)->setTimezone('Asia/Makassar')->format('Y-m-d H:i')
        );
    }

    public function test_cancel_midtrans_cancels_remote_and_local_order(): void
    {
        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
            'https://api.sandbox.midtrans.com/v2/*/cancel' => Http::response([
                'status_code' => '200',
                'transaction_status' => 'cancel',
            ], 200),
        ]);

        $token = $this->memberToken();

        $orderId = (string) $this->withToken($token)
            ->postJson('/api/member/membership/orders', [
                'item_type' => 'membership',
                'membership_plan_id' => $this->silverPlanId,
                'quantity' => 1,
                'payment_method' => 'qris',
            ])
            ->assertCreated()
            ->json('order.orderId');

        DB::table('membership_orders')
            ->where('id', $orderId)
            ->update(['midtrans_order_id' => 'cancel-midtrans-1']);

        $this->withToken($token)
            ->postJson('/api/member/payments/midtrans/cancel', ['orderId' => $orderId])
            ->assertOk()
            ->assertJsonPath('status', 'cancelled');

        $this->assertSame('cancelled', DB::table('membership_orders')->where('id', $orderId)->value('order_status'));
    }

    public function test_cancel_midtrans_falls_back_to_expire_when_qris_cancel_returns_500(): void
    {
        Http::fake([
            'https://example.supabase.co/auth/v1/.well-known/jwks.json' => Http::response($this->jwksPayload, 200),
            'https://api.sandbox.midtrans.com/v2/*/cancel' => Http::response([
                'status_code' => '500',
                'status_message' => 'Sorry. Our system is recovering from unexpected issues. Please retry.',
            ], 500),
            'https://api.sandbox.midtrans.com/v2/*/status' => Http::response([
                'status_code' => '201',
                'transaction_status' => 'pending',
            ], 200),
            'https://api.sandbox.midtrans.com/v2/*/expire' => Http::response([
                'status_code' => '407',
                'transaction_status' => 'expire',
                'status_message' => 'Success, transaction is expired',
            ], 200),
        ]);

        $token = $this->memberToken();

        $orderId = (string) $this->withToken($token)
            ->postJson('/api/member/membership/orders', [
                'item_type' => 'membership',
                'membership_plan_id' => $this->silverPlanId,
                'quantity' => 1,
                'payment_method' => 'qris',
            ])
            ->assertCreated()
            ->json('order.orderId');

        DB::table('membership_orders')
            ->where('id', $orderId)
            ->update(['midtrans_order_id' => 'cancel-qris-fallback-1']);

        $this->withToken($token)
            ->postJson('/api/member/payments/midtrans/cancel', ['orderId' => $orderId])
            ->assertOk()
            ->assertJsonPath('status', 'cancelled');

        $this->assertSame('cancelled', DB::table('membership_orders')->where('id', $orderId)->value('order_status'));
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

    private function seedCatalogAndMember(): void
    {
        DB::table('profiles')->insert([
            'id' => $this->memberId,
            'full_name' => 'Alya Prameswari',
            'email' => 'alya@example.com',
            'phone' => '0811111111',
            'avatar_url' => null,
            'role' => 'member',
            'status' => 'active',
        ]);

        DB::table('membership_plans')->insert([
            'id' => $this->silverPlanId,
            'name' => 'Silver Monthly',
            'description' => 'Akses gym + kelas grup',
            'duration_days' => 30,
            'price' => 350000,
            'benefits' => json_encode(['Akses penuh gym', 'Bonus 2 Token PT']),
            'bonus_tokens' => 2,
            'is_active' => true,
        ]);

        DB::table('pt_token_packages')->insert([
            'id' => $this->tokenPackId,
            'name' => 'Paket 5 Token PT',
            'token_amount' => 5,
            'price' => 400000,
            'is_active' => true,
        ]);
    }

    private function createMembershipSchema(): void
    {
        foreach ([
            'notifications',
            'membership_transactions',
            'membership_order_items',
            'membership_orders',
            'membership_accounts',
            'member_entitlements',
            'pt_token_packages',
            'membership_plans',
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

        Schema::create('membership_plans', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->string('name');
            $table->text('description')->nullable();
            $table->integer('duration_days');
            $table->decimal('price', 12, 2);
            $table->text('benefits')->nullable();
            $table->integer('bonus_tokens')->default(0);
            $table->boolean('is_active')->default(true);
        });

        Schema::create('pt_token_packages', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->string('name');
            $table->integer('token_amount');
            $table->decimal('price', 12, 2);
            $table->boolean('is_active')->default(true);
        });

        Schema::create('member_entitlements', function (Blueprint $table): void {
            $table->string('member_id')->primary();
            $table->integer('pt_credits')->default(0);
            $table->string('updated_at')->nullable();
        });

        Schema::create('membership_accounts', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->string('member_id');
            $table->string('plan_id')->nullable();
            $table->string('plan_name')->nullable();
            $table->string('status')->default('active');
            $table->string('started_at')->nullable();
            $table->string('expires_at')->nullable();
            $table->string('source_order_id')->nullable();
            $table->string('created_at')->nullable();
        });

        Schema::create('membership_orders', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->string('member_id');
            $table->decimal('subtotal', 12, 2);
            $table->decimal('discount', 12, 2)->default(0);
            $table->decimal('total', 12, 2);
            $table->string('payment_method')->nullable();
            $table->string('payment_status')->default('pending');
            $table->string('order_status')->default('pending');
            $table->string('midtrans_order_id')->nullable();
            $table->string('midtrans_transaction_id')->nullable();
            $table->string('payment_channel')->nullable();
            $table->text('payment_qr_url')->nullable();
            $table->text('payment_qr_string')->nullable();
            $table->string('payment_va_number')->nullable();
            $table->string('payment_biller_code')->nullable();
            $table->string('payment_bill_key')->nullable();
            $table->text('payment_deeplink_url')->nullable();
            $table->string('payment_charge_updated_at')->nullable();
            $table->string('payment_charge_in_progress_at')->nullable();
            $table->string('payment_charge_lock_token')->nullable();
            $table->string('expires_at')->nullable();
            $table->string('created_at')->nullable();
            $table->string('updated_at')->nullable();
        });

        Schema::create('membership_order_items', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->string('order_id');
            $table->string('item_type');
            $table->string('membership_plan_id')->nullable();
            $table->string('token_package_id')->nullable();
            $table->string('item_name');
            $table->integer('quantity')->default(1);
            $table->decimal('unit_price', 12, 2);
            $table->decimal('line_total', 12, 2);
            $table->integer('benefit_days')->nullable();
            $table->integer('tokens_per_unit')->nullable();
            $table->integer('bonus_tokens')->default(0);
        });

        Schema::create('membership_transactions', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->string('order_id');
            $table->string('provider');
            $table->string('provider_reference');
            $table->decimal('amount', 12, 2);
            $table->string('status');
            $table->integer('tokens_added')->default(0);
            $table->text('provider_payload')->nullable();
        });

        Schema::create('notifications', function (Blueprint $table): void {
            $table->string('id')->primary();
            $table->string('recipient_user_id');
            $table->string('type');
            $table->string('title');
            $table->text('message');
            $table->string('reference_id')->nullable();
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
