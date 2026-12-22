<?php

namespace App\Services\Membership;

use App\Exceptions\ApiBusinessException;
use Carbon\CarbonImmutable;
use Illuminate\Support\Facades\Cache;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Facades\Schema;
use Illuminate\Support\Str;

class MembershipOrderService
{
    private const GYM_TIMEZONE = 'Asia/Makassar';
    private const ORDER_EXPIRY_MINUTES = 15;
    private const CATALOG_CACHE_KEY = 'membership:catalog:v1';
    private const CATALOG_CACHE_TTL = 300;
    private const MEMBER_DATA_CACHE_TTL = 20;
    private const PENDING_ORDER_CACHE_TTL = 15;

    public static function forgetMemberCache(string $memberId): void
    {
        Cache::forget("member:membership_data:{$memberId}");
        Cache::forget("member:pending_order:{$memberId}");
        Cache::forget("member:notifications_context:{$memberId}");
    }

    /**
     * Mengambil katalog paket Membership dan paket Token PT yang aktif.
     *
     * @return array{membershipPlans: array<int, array<string, mixed>>, ptTokenPacks: array<int, array<string, mixed>>}
     */
    public function getCatalog(): array
    {
        $loader = function (): array {
            $plans = DB::table('membership_plans')
                ->select(['id', 'name', 'description', 'duration_days', 'price', 'benefits', 'bonus_tokens'])
                ->where('is_active', true)
                ->orderBy('price')
                ->get()
                ->map(fn (object $row): array => $this->mapMembershipPlan($row))
                ->values()
                ->all();

            $tokenPacks = DB::table('pt_token_packages')
                ->select(['id', 'name', 'token_amount', 'price'])
                ->where('is_active', true)
                ->orderBy('token_amount')
                ->get()
                ->map(fn (object $row): array => $this->mapTokenPackage($row))
                ->values()
                ->all();

            return [
                'membershipPlans' => $plans,
                'ptTokenPacks' => $tokenPacks,
            ];
        };

        if (app()->runningUnitTests()) {
            return $loader();
        }

        return Cache::remember(self::CATALOG_CACHE_KEY, self::CATALOG_CACHE_TTL, $loader);
    }

    /**
     * Mengambil status membership aktif, saldo Token PT, dan riwayat membership akun member.
     *
     * @return array<string, mixed>
     */
    public function getMemberMembershipData(string $memberId): array
    {
        $loader = function () use ($memberId): array {
            $entitlement = DB::table('member_entitlements')
                ->select(['member_id', 'pt_credits', 'updated_at'])
                ->where('member_id', $memberId)
                ->first();

            $accounts = DB::table('membership_accounts')
                ->select(['id', 'plan_id', 'plan_name', 'status', 'started_at', 'expires_at', 'source_order_id', 'created_at'])
                ->where('member_id', $memberId)
                ->orderByDesc('expires_at')
                ->orderByDesc('created_at')
                ->get();

            $now = CarbonImmutable::now();
            $activeRecord = $accounts->first(static function (object $record) use ($now): bool {
                if ((string) $record->status !== 'active') {
                    return false;
                }

                if (empty($record->started_at) || empty($record->expires_at)) {
                    return false;
                }

                $startedAt = CarbonImmutable::parse((string) $record->started_at);
                $expiresAt = CarbonImmutable::parse((string) $record->expires_at);

                return $startedAt->lessThanOrEqualTo($now) && $expiresAt->greaterThan($now);
            });

            return [
                'memberId' => $memberId,
                'membershipStatus' => $activeRecord !== null ? 'active' : 'inactive',
                'ptCredits' => max(0, (int) ($entitlement->pt_credits ?? 0)),
                'activeMembership' => $activeRecord !== null ? [
                    'id' => (string) $activeRecord->id,
                    'planId' => $activeRecord->plan_id ? (string) $activeRecord->plan_id : null,
                    'planName' => (string) ($activeRecord->plan_name ?? ''),
                    'status' => (string) $activeRecord->status,
                    'startedAt' => $activeRecord->started_at,
                    'expiresAt' => $activeRecord->expires_at,
                    'sourceOrderId' => $activeRecord->source_order_id ? (string) $activeRecord->source_order_id : null,
                ] : null,
                'membershipAccounts' => $accounts->values()->all(),
            ];
        };

        if (app()->runningUnitTests()) {
            return $loader();
        }

        return Cache::remember("member:membership_data:{$memberId}", self::MEMBER_DATA_CACHE_TTL, $loader);
    }

    /**
     * Membuat order Membership dan/atau Token PT berdasarkan harga resmi di database.
     *
     * @param  array{item_type: string, membership_plan_id?: ?string, token_package_id?: ?string, quantity?: int, payment_method?: ?string}  $input
     * @return array<string, mixed>
     */
    public function createOrder(string $memberId, array $input): array
    {
        $itemType = (string) $input['item_type'];
        $planId = $input['membership_plan_id'] ?? null;
        $tokenPackageId = $input['token_package_id'] ?? null;
        $quantity = (int) ($input['quantity'] ?? 1);
        $paymentMethod = $input['payment_method'] ?? null;

        if ($quantity < 1 || $quantity > 100) {
            throw new ApiBusinessException('Jumlah pembelian harus antara 1 sampai 100.', 422, 'invalid_quantity');
        }

        if ($paymentMethod !== null && ! in_array($paymentMethod, ['qris', 'virtual_account'], true)) {
            throw new ApiBusinessException('Metode pembayaran tidak didukung.', 422, 'invalid_payment_method');
        }

        $hasMembership = false;
        $hasTokens = false;

        if ($itemType === 'membership') {
            if (! $planId || $tokenPackageId || $quantity !== 1) {
                throw new ApiBusinessException('Pilih satu paket membership yang valid.', 422, 'invalid_item');
            }
            $hasMembership = true;
        } elseif ($itemType === 'pt_tokens') {
            if (! $tokenPackageId || $planId) {
                throw new ApiBusinessException('Pilih satu paket token PT yang valid.', 422, 'invalid_item');
            }

            if (! $this->hasActiveMembership($memberId)) {
                throw new ApiBusinessException(
                    'Membership harus aktif untuk membeli Token PT saja.',
                    403,
                    'membership_required'
                );
            }

            $hasTokens = true;
        } elseif ($itemType === 'membership_and_tokens') {
            if (! $planId || ! $tokenPackageId) {
                throw new ApiBusinessException('Pilih paket membership dan paket token PT.', 422, 'invalid_item');
            }
            $hasMembership = true;
            $hasTokens = true;
        } else {
            throw new ApiBusinessException('Jenis item tidak didukung.', 422, 'invalid_item_type');
        }

        return DB::transaction(function () use ($memberId, $hasMembership, $hasTokens, $planId, $tokenPackageId, $quantity, $paymentMethod, $itemType): array {
            $subtotal = 0.0;
            $planRow = null;
            $tokenRow = null;

            if ($hasMembership) {
                $planRow = DB::table('membership_plans')
                    ->where('id', $planId)
                    ->where('is_active', true)
                    ->first();

                if (! $planRow) {
                    throw new ApiBusinessException('Paket membership tidak ditemukan atau tidak aktif.', 404, 'plan_not_found');
                }

                if ((int) $planRow->duration_days <= 0 || (int) ($planRow->bonus_tokens ?? 0) < 0) {
                    throw new ApiBusinessException('Data paket membership tidak valid.', 422, 'invalid_plan');
                }

                $subtotal += (float) $planRow->price;
            }

            if ($hasTokens) {
                $tokenRow = DB::table('pt_token_packages')
                    ->where('id', $tokenPackageId)
                    ->where('is_active', true)
                    ->first();

                if (! $tokenRow) {
                    throw new ApiBusinessException('Paket token PT tidak ditemukan atau tidak aktif.', 404, 'token_package_not_found');
                }

                if ((int) $tokenRow->token_amount <= 0) {
                    throw new ApiBusinessException('Jumlah token PT tidak valid.', 422, 'invalid_token_package');
                }

                $subtotal += ((float) $tokenRow->price) * $quantity;
            }

            $orderId = (string) Str::uuid();
            $now = CarbonImmutable::now();
            $expiresAt = $now->addMinutes(self::ORDER_EXPIRY_MINUTES);

            DB::table('membership_orders')->insert([
                'id' => $orderId,
                'member_id' => $memberId,
                'subtotal' => $subtotal,
                'discount' => 0,
                'total' => $subtotal,
                'payment_method' => $paymentMethod,
                'payment_status' => 'pending',
                'order_status' => 'pending',
                'expires_at' => $expiresAt->toIso8601String(),
                'created_at' => $now->toIso8601String(),
                'updated_at' => $now->toIso8601String(),
            ]);

            if ($planRow) {
                DB::table('membership_order_items')->insert([
                    'id' => (string) Str::uuid(),
                    'order_id' => $orderId,
                    'item_type' => 'membership',
                    'membership_plan_id' => $planRow->id,
                    'item_name' => $planRow->name,
                    'quantity' => 1,
                    'unit_price' => (float) $planRow->price,
                    'line_total' => (float) $planRow->price,
                    'benefit_days' => (int) $planRow->duration_days,
                    'tokens_per_unit' => null,
                    'bonus_tokens' => (int) ($planRow->bonus_tokens ?? 0),
                ]);
            }

            if ($tokenRow) {
                DB::table('membership_order_items')->insert([
                    'id' => (string) Str::uuid(),
                    'order_id' => $orderId,
                    'item_type' => 'pt_tokens',
                    'token_package_id' => $tokenRow->id,
                    'item_name' => $tokenRow->name,
                    'quantity' => $quantity,
                    'unit_price' => (float) $tokenRow->price,
                    'line_total' => ((float) $tokenRow->price) * $quantity,
                    'benefit_days' => null,
                    'tokens_per_unit' => (int) $tokenRow->token_amount,
                    'bonus_tokens' => 0,
                ]);
            }

            self::forgetMemberCache($memberId);

            return [
                'orderId' => $orderId,
                'itemType' => $itemType,
                'total' => $subtotal,
                'paymentMethod' => $paymentMethod,
                'expiresAt' => $expiresAt->toIso8601String(),
            ];
        });
    }

    /**
     * Mengambil pesanan tertunda terbaru milik member yang belum kedaluwarsa.
     *
     * @return array<string, mixed>|null
     */
    public function getPendingOrder(string $memberId): ?array
    {
        $loader = function () use ($memberId): ?array {
            $order = DB::table('membership_orders')
                ->select(['id', 'total', 'payment_method', 'payment_status', 'order_status', 'expires_at', 'created_at'])
                ->where('member_id', $memberId)
                ->where('payment_status', 'pending')
                ->where('order_status', 'pending')
                ->orderByDesc('created_at')
                ->first();

            if (! $order) {
                return null;
            }

            if (! empty($order->expires_at) && CarbonImmutable::parse((string) $order->expires_at)->lessThanOrEqualTo(CarbonImmutable::now())) {
                return null;
            }

            $items = DB::table('membership_order_items')
                ->select(['item_type', 'item_name', 'membership_plan_id', 'token_package_id', 'quantity', 'tokens_per_unit', 'bonus_tokens', 'line_total'])
                ->where('order_id', $order->id)
                ->get();

            $membershipItem = $items->firstWhere('item_type', 'membership');
            $tokenItem = $items->firstWhere('item_type', 'pt_tokens');

            $labels = [];
            if ($membershipItem && ! empty($membershipItem->item_name)) {
                $labels[] = (string) $membershipItem->item_name;
                if ((int) ($membershipItem->bonus_tokens ?? 0) > 0) {
                    $labels[] = 'Bonus '.(int) $membershipItem->bonus_tokens.' Token PT';
                }
            }
            if ($tokenItem) {
                $totalTokens = (int) ($tokenItem->tokens_per_unit ?? 0) * max(1, (int) ($tokenItem->quantity ?? 1));
                $labels[] = $totalTokens > 0 ? "{$totalTokens} Token PT" : (string) $tokenItem->item_name;
            }

            $isQris = (string) $order->payment_method === 'qris';

            return [
                'id' => (string) $order->id,
                'total' => (float) $order->total,
                'paymentMethod' => $isQris ? 'QRIS' : 'VA',
                'paymentRoute' => $isQris ? '/membership/payment/qris' : '/membership/payment/va',
                'paymentStatus' => (string) $order->payment_status,
                'orderStatus' => (string) $order->order_status,
                'expiresAt' => $order->expires_at,
                'createdAt' => $order->created_at,
                'planId' => $membershipItem ? $this->getLegacyMembershipId((string) $membershipItem->item_name) : null,
                'tokenPackId' => $tokenItem ? 'token-'.((int) ($tokenItem->tokens_per_unit ?? 0)) : null,
                'itemLabel' => $labels !== [] ? implode(' + ', $labels) : 'Paket Membership',
            ];
        };

        if (app()->runningUnitTests()) {
            return $loader();
        }

        return Cache::remember("member:pending_order:{$memberId}", self::PENDING_ORDER_CACHE_TTL, $loader);
    }

    /**
     * Mengambil detail satu order milik member (termasuk instruksi Midtrans).
     *
     * @return array<string, mixed>
     */
    public function getOrder(string $memberId, string $orderId): array
    {
        $order = DB::table('membership_orders')
            ->where('id', $orderId)
            ->where('member_id', $memberId)
            ->first();

        if (! $order) {
            throw new ApiBusinessException('Pesanan tidak ditemukan atau bukan milik akun ini.', 404, 'order_not_found');
        }

        $items = DB::table('membership_order_items')
            ->where('order_id', $order->id)
            ->orderBy('id')
            ->get()
            ->values()
            ->all();

        return [
            'id' => (string) $order->id,
            'memberId' => (string) $order->member_id,
            'subtotal' => (float) $order->subtotal,
            'discount' => (float) ($order->discount ?? 0),
            'total' => (float) $order->total,
            'paymentMethod' => $order->payment_method,
            'paymentStatus' => (string) $order->payment_status,
            'orderStatus' => (string) $order->order_status,
            'midtransOrderId' => $order->midtrans_order_id ?? null,
            'midtransTransactionId' => $order->midtrans_transaction_id ?? null,
            'paymentChannel' => $order->payment_channel ?? null,
            'qrUrl' => $order->payment_qr_url ?? null,
            'qrString' => $order->payment_qr_string ?? null,
            'vaNumber' => $order->payment_va_number ?? null,
            'billerCode' => $order->payment_biller_code ?? null,
            'billKey' => $order->payment_bill_key ?? null,
            'deeplinkUrl' => $order->payment_deeplink_url ?? null,
            'expiresAt' => $order->expires_at ?? null,
            'paidAt' => $order->paid_at ?? ((string) $order->payment_status === 'paid' ? ($order->updated_at ?? null) : null),
            'createdAt' => $order->created_at ?? null,
            'items' => $items,
        ];
    }

    /**
     * Membatalkan order milik member secara atomik (atau menandai expired jika waktu sudah lewat).
     */
    public function cancelOrder(string $memberId, string $orderId): string
    {
        return DB::transaction(function () use ($memberId, $orderId): string {
            $order = DB::table('membership_orders')
                ->where('id', $orderId)
                ->where('member_id', $memberId)
                ->lockForUpdate()
                ->first();

            if (! $order) {
                throw new ApiBusinessException('Pesanan tidak ditemukan atau bukan milikmu.', 404, 'order_not_found');
            }

            if ((string) $order->payment_status === 'paid' || (string) $order->order_status === 'paid') {
                throw new ApiBusinessException('Pesanan yang sudah dibayar tidak dapat dibatalkan.', 409, 'order_already_paid');
            }

            if ((string) $order->payment_status === 'cancelled' && (string) $order->order_status === 'cancelled') {
                return 'cancelled';
            }

            if ((string) $order->payment_status === 'expired' && (string) $order->order_status === 'expired') {
                return 'expired';
            }

            if ((string) $order->payment_status !== 'pending' || (string) $order->order_status !== 'pending') {
                throw new ApiBusinessException('Pesanan tidak dapat dibatalkan pada status saat ini.', 422, 'invalid_order_status');
            }

            $now = CarbonImmutable::now();
            $expiresAt = ! empty($order->expires_at)
                ? CarbonImmutable::parse((string) $order->expires_at)
                : CarbonImmutable::parse((string) $order->created_at)->addMinutes(self::ORDER_EXPIRY_MINUTES);

            if ($expiresAt->lessThanOrEqualTo($now)) {
                DB::table('membership_orders')
                    ->where('id', $orderId)
                    ->update([
                        'payment_status' => 'expired',
                        'order_status' => 'expired',
                        'expires_at' => $expiresAt->toIso8601String(),
                        'updated_at' => $now->toIso8601String(),
                    ]);

                return 'expired';
            }

            DB::table('membership_orders')
                ->where('id', $orderId)
                ->update([
                    'payment_status' => 'cancelled',
                    'order_status' => 'cancelled',
                    'updated_at' => $now->toIso8601String(),
                ]);

            self::forgetMemberCache($memberId);

            return 'cancelled';
        });
    }

    /**
     * Finalisasi pembayaran order secara atomik & idempoten:
     * - Menghitung durasi bulanan (kelipatan 30 hari) per bulan kalender zona Asia/Makassar
     * - Memperpanjang dari tanggal berakhir membership aktif terakhir
     * - Menambahkan bonus token + paket token ke member_entitlements
     * - Mencatat transaksi di membership_transactions dan notifikasi pembayaran berhasil.
     *
     * @param  array<string, mixed>  $providerPayload
     */
    public function finalizeOrderPayment(
        string $orderId,
        string $provider,
        string $providerReference,
        float $amount,
        array $providerPayload = [],
    ): void {
        if (trim($provider) === '') {
            throw new ApiBusinessException('Nama payment provider wajib diisi.', 422, 'invalid_provider');
        }

        if (trim($providerReference) === '') {
            throw new ApiBusinessException('Referensi transaksi provider wajib diisi.', 422, 'invalid_reference');
        }

        DB::transaction(function () use ($orderId, $provider, $providerReference, $amount, $providerPayload): void {
            $order = DB::table('membership_orders')
                ->where('id', $orderId)
                ->lockForUpdate()
                ->first();

            if (! $order) {
                throw new ApiBusinessException('Order pembayaran tidak ditemukan.', 404, 'order_not_found');
            }

            // Idempoten bila webhook/sync memanggil ulang untuk order yang sudah lunas.
            if ((string) $order->payment_status === 'paid' && (string) $order->order_status === 'paid') {
                return;
            }

            if (abs((float) $order->total - $amount) > 0.01) {
                throw new ApiBusinessException(
                    'Nominal pembayaran tidak sesuai dengan total order.',
                    422,
                    'amount_mismatch'
                );
            }

            $now = CarbonImmutable::now();
            $nowIso = $now->toIso8601String();

            DB::table('membership_orders')
                ->where('id', $orderId)
                ->update([
                    'payment_status' => 'paid',
                    'order_status' => 'paid',
                    'updated_at' => $nowIso,
                    'payment_charge_in_progress_at' => null,
                    'payment_charge_lock_token' => null,
                ]);

            $transactionId = (string) Str::uuid();
            if (Schema::hasTable('membership_transactions')) {
                DB::table('membership_transactions')->insert([
                    'id' => $transactionId,
                    'order_id' => $orderId,
                    'provider' => $provider,
                    'provider_reference' => $providerReference,
                    'amount' => $amount,
                    'status' => 'paid',
                    'tokens_added' => 0,
                    'provider_payload' => json_encode($providerPayload, JSON_UNESCAPED_UNICODE),
                ]);
            }

            $items = DB::table('membership_order_items')
                ->where('order_id', $orderId)
                ->orderBy('id')
                ->get();

            $tokensAdded = 0;

            foreach ($items as $item) {
                $qty = max(1, (int) ($item->quantity ?? 1));

                if ((string) $item->item_type === 'membership') {
                    $benefitDays = (int) ($item->benefit_days ?? 0);
                    $bonusTokens = (int) ($item->bonus_tokens ?? 0);

                    if ($benefitDays <= 0) {
                        throw new ApiBusinessException('Snapshot durasi membership tidak tersedia.', 422, 'invalid_snapshot');
                    }

                    $latestActiveExpiry = DB::table('membership_accounts')
                        ->where('member_id', $order->member_id)
                        ->where('status', 'active')
                        ->where('expires_at', '>', $nowIso)
                        ->max('expires_at');

                    $baseUtc = $latestActiveExpiry
                        ? CarbonImmutable::parse((string) $latestActiveExpiry)
                        : $now;

                    if ($baseUtc->lessThan($now)) {
                        $baseUtc = $now;
                    }

                    $baseLocal = $baseUtc->setTimezone(self::GYM_TIMEZONE);

                    // Paket bulanan (kelipatan 30 hari) dihitung per bulan kalender, bukan 30 hari datar.
                    if ($benefitDays % 30 === 0) {
                        $months = intdiv($benefitDays, 30) * $qty;
                        $newExpiryLocal = $baseLocal->addMonthsNoOverflow($months);
                    } else {
                        $newExpiryLocal = $baseLocal->addDays($benefitDays * $qty);
                    }

                    DB::table('membership_accounts')->insert([
                        'id' => (string) Str::uuid(),
                        'member_id' => $order->member_id,
                        'plan_id' => $item->membership_plan_id,
                        'plan_name' => $item->item_name,
                        'status' => 'active',
                        'started_at' => $nowIso,
                        'expires_at' => $newExpiryLocal->utc()->toIso8601String(),
                        'source_order_id' => $orderId,
                        'created_at' => $nowIso,
                    ]);

                    $tokensAdded += $bonusTokens * $qty;
                } elseif ((string) $item->item_type === 'pt_tokens') {
                    $tokensPerUnit = (int) ($item->tokens_per_unit ?? 0);
                    if ($tokensPerUnit <= 0) {
                        throw new ApiBusinessException('Snapshot jumlah token tidak valid.', 422, 'invalid_snapshot');
                    }

                    $tokensAdded += $tokensPerUnit * $qty;
                }
            }

            if ($tokensAdded > 0) {
                $existingEntitlement = DB::table('member_entitlements')
                    ->where('member_id', $order->member_id)
                    ->lockForUpdate()
                    ->first();

                if ($existingEntitlement) {
                    DB::table('member_entitlements')
                        ->where('member_id', $order->member_id)
                        ->update([
                            'pt_credits' => ((int) $existingEntitlement->pt_credits) + $tokensAdded,
                            'updated_at' => $nowIso,
                        ]);
                } else {
                    DB::table('member_entitlements')->insert([
                        'member_id' => $order->member_id,
                        'pt_credits' => $tokensAdded,
                        'updated_at' => $nowIso,
                    ]);
                }
            }

            if (Schema::hasTable('membership_transactions')) {
                DB::table('membership_transactions')
                    ->where('id', $transactionId)
                    ->update(['tokens_added' => $tokensAdded]);
            }

            if (Schema::hasTable('notifications')) {
                DB::table('notifications')->insert([
                    'id' => (string) Str::uuid(),
                    'recipient_user_id' => $order->member_id,
                    'type' => 'payment_success',
                    'title' => 'Pembayaran berhasil',
                    'message' => 'Pembayaran order BugarHub telah dikonfirmasi.',
                    'reference_id' => $orderId,
                ]);
            }

            self::forgetMemberCache((string) $order->member_id);
        });
    }

    private function hasActiveMembership(string $memberId): bool
    {
        $nowIso = CarbonImmutable::now()->toIso8601String();

        return DB::table('membership_accounts')
            ->where('member_id', $memberId)
            ->where('status', 'active')
            ->where(function ($query) use ($nowIso): void {
                $query->whereNull('started_at')->orWhere('started_at', '<=', $nowIso);
            })
            ->where(function ($query) use ($nowIso): void {
                $query->whereNull('expires_at')->orWhere('expires_at', '>', $nowIso);
            })
            ->exists();
    }

    /**
     * @return array<string, mixed>
     */
    private function mapMembershipPlan(object $row): array
    {
        $name = (string) $row->name;
        $normalized = strtolower($name);
        $icon = 'dumbbell';
        $featured = false;

        if (str_contains($normalized, 'silver')) {
            $icon = 'bolt';
            $featured = true;
        } elseif (str_contains($normalized, 'gold')) {
            $icon = 'crown';
        }

        $benefits = [];
        if (is_array($row->benefits)) {
            $benefits = $row->benefits;
        } elseif (is_string($row->benefits) && trim($row->benefits) !== '') {
            $decoded = json_decode($row->benefits, true);
            $benefits = is_array($decoded) ? $decoded : [];
        }

        return [
            'id' => $this->getLegacyMembershipId($name),
            'databaseId' => (string) $row->id,
            'name' => $name,
            'price' => (float) $row->price,
            'durationDays' => (int) $row->duration_days,
            'bonusTokens' => (int) ($row->bonus_tokens ?? 0),
            'description' => (string) ($row->description ?: 'Paket Membership BugarHub.'),
            'features' => $benefits,
            'icon' => $icon,
            'featured' => $featured,
        ];
    }

    /**
     * @return array<string, mixed>
     */
    private function mapTokenPackage(object $row): array
    {
        $tokens = (int) $row->token_amount;

        return [
            'id' => "token-{$tokens}",
            'databaseId' => (string) $row->id,
            'name' => (string) $row->name,
            'tokens' => $tokens,
            'price' => (float) $row->price,
            'description' => $tokens === 1 ? 'Untuk satu sesi PT' : 'Paket token untuk sesi latihan PT',
            'featured' => $tokens === 5,
        ];
    }

    private function getLegacyMembershipId(string $name): string
    {
        $normalized = strtolower($name);

        if (str_contains($normalized, 'bronze')) {
            return 'bronze';
        }
        if (str_contains($normalized, 'silver')) {
            return 'silver';
        }
        if (str_contains($normalized, 'gold')) {
            return 'gold';
        }

        return 'membership-'.preg_replace('/\s+/', '-', trim($normalized));
    }
}
