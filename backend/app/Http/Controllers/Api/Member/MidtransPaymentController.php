<?php

namespace App\Http\Controllers\Api\Member;

use App\Http\Controllers\Controller;
use App\Services\Membership\MembershipOrderService;
use App\Services\Midtrans\MidtransClient;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;
use Illuminate\Support\Str;

class MidtransPaymentController extends Controller
{
    private const LOCK_TTL_SECONDS = 30;

    public function __construct(
        private readonly MidtransClient $midtrans,
        private readonly MembershipOrderService $membershipOrders,
    ) {}

    public function charge(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $validated = $request->validate([
            'order_id' => ['required_without:orderId', 'string'],
            'orderId' => ['required_without:order_id', 'string'],
            'channel' => ['required', 'string'],
            'callback_url' => ['nullable', 'url'],
            'callbackUrl' => ['nullable', 'url'],
        ]);

        $orderId = (string) ($validated['order_id'] ?? $validated['orderId']);
        $channel = $this->midtrans->normalizeChannel($validated['channel']);
        $callbackUrl = $validated['callback_url'] ?? $validated['callbackUrl'] ?? null;

        if (! $this->midtrans->isSupportedChannel($channel)) {
            return response()->json([
                'message' => sprintf(
                    'Channel "%s" belum didukung oleh Midtrans Core API standar. Silakan pilih QRIS, BCA, Mandiri, BRI, BNI, Permata, CIMB, GoPay, atau ShopeePay.',
                    strtoupper($channel)
                ),
            ], 400);
        }

        $order = DB::table('membership_orders')
            ->where('id', $orderId)
            ->where('member_id', $authUser['id'])
            ->first();

        if (! $order) {
            return response()->json([
                'message' => 'Pesanan tidak ditemukan atau bukan milik akun ini.',
            ], 404);
        }

        if ((string) $order->payment_status === 'paid' && (string) $order->order_status === 'paid') {
            return response()->json([
                'message' => 'Pesanan ini sudah dibayar.',
                'alreadyPaid' => true,
            ], 409);
        }

        if ((string) $order->payment_status !== 'pending' || (string) $order->order_status !== 'pending') {
            return response()->json([
                'message' => 'Pesanan tidak berada dalam status menunggu pembayaran.',
            ], 400);
        }

        $now = CarbonImmutable::now();
        $expiresAt = ! empty($order->expires_at) ? CarbonImmutable::parse((string) $order->expires_at) : null;
        if ($expiresAt !== null && $expiresAt->lessThanOrEqualTo($now)) {
            return response()->json(['message' => 'Pesanan sudah kedaluwarsa.'], 400);
        }

        if ($this->hasCachedInstructionForChannel($order, $channel)) {
            return response()->json($this->buildChargeResponseFromOrder($order, true));
        }

        // Kunci atomik agar request paralel tidak memicu double-charge ke Midtrans.
        $lockToken = (string) Str::uuid();
        $staleBefore = $now->subSeconds(self::LOCK_TTL_SECONDS)->toIso8601String();

        $locked = DB::table('membership_orders')
            ->where('id', $orderId)
            ->where('payment_status', 'pending')
            ->where('order_status', 'pending')
            ->where(function ($query) use ($staleBefore): void {
                $query->whereNull('payment_charge_in_progress_at')
                    ->orWhere('payment_charge_in_progress_at', '<', $staleBefore);
            })
            ->update([
                'payment_charge_in_progress_at' => $now->toIso8601String(),
                'payment_charge_lock_token' => $lockToken,
            ]);

        if ($locked === 0) {
            return response()->json([
                'message' => 'Permintaan pembayaran sedang diproses, silakan tunggu beberapa detik.',
            ], 409);
        }

        try {
            $lockedOrder = DB::table('membership_orders')->where('id', $orderId)->first();
            if (! $lockedOrder) {
                return response()->json(['message' => 'Pesanan tidak ditemukan.'], 404);
            }

            if ((string) $lockedOrder->payment_status === 'paid' && (string) $lockedOrder->order_status === 'paid') {
                return response()->json([
                    'message' => 'Pesanan ini sudah dibayar.',
                    'alreadyPaid' => true,
                ], 409);
            }

            if ($this->hasCachedInstructionForChannel($lockedOrder, $channel)) {
                return response()->json($this->buildChargeResponseFromOrder($lockedOrder, true));
            }

            // Jika sebelumnya ada transaksi Midtrans untuk channel lain, batalkan dulu sebelum charge baru.
            if (! empty($lockedOrder->midtrans_order_id)) {
                $cancelPrev = $this->midtrans->cancelTransaction((string) $lockedOrder->midtrans_order_id);

                if (! empty($cancelPrev['alreadyPaid'])) {
                    $statusRes = $this->midtrans->getStatus((string) $lockedOrder->midtrans_order_id);
                    $statusData = $statusRes['data'];

                    $this->membershipOrders->finalizeOrderPayment(
                        (string) $lockedOrder->id,
                        'midtrans',
                        (string) ($statusData['transaction_id'] ?? $lockedOrder->midtrans_order_id),
                        (float) ($statusData['gross_amount'] ?? $lockedOrder->total),
                        $statusData
                    );

                    return response()->json([
                        'message' => 'Pembayaran sebelumnya sudah diterima oleh Midtrans.',
                        'alreadyPaid' => true,
                    ], 409);
                }

                if (! $cancelPrev['ok']) {
                    $isExpired = ! empty($cancelPrev['expired']);

                    return response()->json([
                        'message' => $cancelPrev['message'] ?: 'Gagal membatalkan transaksi Midtrans sebelumnya.',
                        'expired' => $isExpired,
                        'midtransStatus' => $cancelPrev['midtransStatus'] ?? null,
                    ], $isExpired ? 409 : 502);
                }
            }

            $remainingMinutes = $expiresAt !== null
                ? max(1, (int) ceil($now->diffInSeconds($expiresAt, false) / 60))
                : 15;

            $compactId = str_replace('-', '', (string) $lockedOrder->id);
            $nextMidtransOrderId = $compactId.'-'.base_convert((string) (int) (microtime(true) * 1000), 10, 36);

            $chargeBody = $this->midtrans->buildChargePayload(
                $nextMidtransOrderId,
                (int) round((float) $lockedOrder->total),
                $channel,
                [
                    'firstName' => (string) ($authUser['full_name'] ?? 'Member BugarHub'),
                    'email' => $authUser['email'] ?? null,
                    'phone' => $authUser['phone'] ?? null,
                ],
                $remainingMinutes,
                $callbackUrl
            );

            $chargeRes = $this->midtrans->request('/v2/charge', 'POST', $chargeBody);
            $chargeResult = $chargeRes['data'];
            $statusCode = (string) ($chargeResult['status_code'] ?? '');

            if (! str_starts_with($statusCode, '2')) {
                return response()->json([
                    'message' => (string) ($chargeResult['status_message'] ?? 'Midtrans menolak permintaan pembuatan pembayaran.'),
                    'midtransStatusCode' => $statusCode !== '' ? $statusCode : null,
                ], 400);
            }

            $paymentInfo = $this->midtrans->extractPaymentInfo($chargeResult);

            $saved = DB::table('membership_orders')
                ->where('id', $lockedOrder->id)
                ->where('payment_status', 'pending')
                ->where('payment_charge_lock_token', $lockToken)
                ->update([
                    'midtrans_order_id' => $nextMidtransOrderId,
                    'midtrans_transaction_id' => $paymentInfo['transactionId'],
                    'payment_channel' => $channel,
                    'payment_qr_url' => $paymentInfo['qrUrl'],
                    'payment_qr_string' => $paymentInfo['qrString'],
                    'payment_va_number' => $paymentInfo['vaNumber'],
                    'payment_biller_code' => $paymentInfo['billerCode'],
                    'payment_bill_key' => $paymentInfo['billKey'],
                    'payment_deeplink_url' => $paymentInfo['deeplinkUrl'],
                    'payment_charge_updated_at' => now()->toIso8601String(),
                    'payment_charge_in_progress_at' => null,
                    'payment_charge_lock_token' => null,
                ]);

            if ($saved === 0) {
                $reconcile = $this->midtrans->cancelTransaction($nextMidtransOrderId);
                if (! empty($reconcile['alreadyPaid'])) {
                    $statusRes = $this->midtrans->getStatus($nextMidtransOrderId);
                    $statusData = $statusRes['data'];

                    $this->membershipOrders->finalizeOrderPayment(
                        (string) $lockedOrder->id,
                        'midtrans',
                        (string) ($statusData['transaction_id'] ?? $nextMidtransOrderId),
                        (float) ($statusData['gross_amount'] ?? $lockedOrder->total),
                        $statusData
                    );

                    return response()->json([
                        'message' => 'Pembayaran sudah diterima oleh Midtrans.',
                        'alreadyPaid' => true,
                    ], 409);
                }

                return response()->json([
                    'message' => 'Gagal menyimpan instruksi pembayaran. Transaksi Midtrans baru telah dibatalkan otomatis.',
                ], 500);
            }

            $lockToken = '';

            return response()->json([
                'orderId' => (string) $lockedOrder->id,
                'midtransOrderId' => $nextMidtransOrderId,
                'channel' => $channel,
                'transactionId' => $paymentInfo['transactionId'],
                'qrUrl' => $paymentInfo['qrUrl'],
                'qrString' => $paymentInfo['qrString'],
                'vaNumber' => $paymentInfo['vaNumber'],
                'billerCode' => $paymentInfo['billerCode'],
                'billKey' => $paymentInfo['billKey'],
                'deeplinkUrl' => $paymentInfo['deeplinkUrl'],
                'reused' => false,
            ]);
        } finally {
            if ($lockToken !== '') {
                DB::table('membership_orders')
                    ->where('id', $orderId)
                    ->where('payment_charge_lock_token', $lockToken)
                    ->update([
                        'payment_charge_in_progress_at' => null,
                        'payment_charge_lock_token' => null,
                    ]);
            }
        }
    }

    public function sync(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $validated = $request->validate([
            'order_id' => ['required_without:orderId', 'string'],
            'orderId' => ['required_without:order_id', 'string'],
        ]);

        $orderId = (string) ($validated['order_id'] ?? $validated['orderId']);

        $order = DB::table('membership_orders')
            ->where('id', $orderId)
            ->where('member_id', $authUser['id'])
            ->first();

        if (! $order) {
            return response()->json([
                'message' => 'Pesanan tidak ditemukan atau bukan milik akun ini.',
            ], 404);
        }

        if ((string) $order->payment_status === 'paid' && (string) $order->order_status === 'paid') {
            return response()->json(['synced' => true, 'paymentStatus' => 'paid']);
        }

        if ($this->isChargeLockActive($order)) {
            return response()->json([
                'synced' => false,
                'switching' => true,
                'paymentStatus' => (string) $order->payment_status,
            ]);
        }

        if (
            (string) $order->payment_status !== 'pending' ||
            (string) $order->order_status !== 'pending' ||
            empty($order->midtrans_order_id)
        ) {
            return response()->json([
                'synced' => false,
                'paymentStatus' => (string) $order->payment_status,
            ]);
        }

        $statusRes = $this->midtrans->getStatus((string) $order->midtrans_order_id);
        $statusData = $statusRes['data'];

        if (! $statusRes['ok'] || empty($statusData['transaction_status'])) {
            return response()->json([
                'synced' => false,
                'paymentStatus' => (string) $order->payment_status,
            ]);
        }

        $txStatus = (string) $statusData['transaction_status'];
        $txFraud = (string) ($statusData['fraud_status'] ?? '');
        $isPaid = $txStatus === 'settlement' || ($txStatus === 'capture' && $txFraud === 'accept');

        if ($isPaid) {
            $this->membershipOrders->finalizeOrderPayment(
                (string) $order->id,
                'midtrans',
                (string) ($statusData['transaction_id'] ?? $order->midtrans_order_id),
                (float) ($statusData['gross_amount'] ?? $order->total),
                $statusData
            );

            return response()->json(['synced' => true, 'paymentStatus' => 'paid']);
        }

        if (in_array($txStatus, ['expire', 'cancel', 'deny'], true)) {
            $nextStatus = $txStatus === 'expire' ? 'expired' : 'cancelled';
            $updated = DB::table('membership_orders')
                ->where('id', $order->id)
                ->where('payment_status', 'pending')
                ->where('midtrans_order_id', $order->midtrans_order_id)
                ->whereNull('payment_charge_in_progress_at')
                ->update([
                    'payment_status' => $nextStatus,
                    'order_status' => $nextStatus,
                    'updated_at' => now()->toIso8601String(),
                ]);

            return response()->json([
                'synced' => $updated > 0,
                'paymentStatus' => $updated > 0 ? $nextStatus : (string) $order->payment_status,
            ]);
        }

        return response()->json([
            'synced' => true,
            'paymentStatus' => (string) $order->payment_status,
            'midtransStatus' => $txStatus,
        ]);
    }

    public function cancel(Request $request): JsonResponse
    {
        $authUser = (array) $request->attributes->get('auth_user');

        $validated = $request->validate([
            'order_id' => ['required_without:orderId', 'string'],
            'orderId' => ['required_without:order_id', 'string'],
        ]);

        $orderId = (string) ($validated['order_id'] ?? $validated['orderId']);

        $order = DB::table('membership_orders')
            ->where('id', $orderId)
            ->where('member_id', $authUser['id'])
            ->first();

        if (! $order) {
            return response()->json([
                'message' => 'Pesanan tidak ditemukan atau bukan milik akun ini.',
            ], 404);
        }

        if (! empty($order->midtrans_order_id) && (string) $order->payment_status === 'pending') {
            $cancelResult = $this->midtrans->cancelTransaction((string) $order->midtrans_order_id);

            if (! $cancelResult['ok']) {
                return response()->json([
                    'message' => $cancelResult['message'],
                    'alreadyPaid' => ! empty($cancelResult['alreadyPaid']),
                    'expired' => ! empty($cancelResult['expired']),
                    'midtransStatus' => $cancelResult['midtransStatus'] ?? null,
                ], ! empty($cancelResult['alreadyPaid']) ? 409 : 502);
            }
        }

        $status = $this->membershipOrders->cancelOrder((string) $authUser['id'], $orderId);

        return response()->json(['status' => $status]);
    }

    private function hasCachedInstructionForChannel(object $order, string $channel): bool
    {
        return (string) ($order->payment_channel ?? '') === $channel
            && ! empty($order->midtrans_order_id)
            && (
                ! empty($order->payment_qr_url)
                || ! empty($order->payment_qr_string)
                || ! empty($order->payment_va_number)
                || ! empty($order->payment_bill_key)
                || ! empty($order->payment_deeplink_url)
            );
    }

    /**
     * @return array<string, mixed>
     */
    private function buildChargeResponseFromOrder(object $order, bool $reused): array
    {
        return [
            'orderId' => (string) $order->id,
            'midtransOrderId' => $order->midtrans_order_id,
            'channel' => $order->payment_channel,
            'transactionId' => $order->midtrans_transaction_id,
            'qrUrl' => $order->payment_qr_url,
            'qrString' => $order->payment_qr_string,
            'vaNumber' => $order->payment_va_number,
            'billerCode' => $order->payment_biller_code,
            'billKey' => $order->payment_bill_key,
            'deeplinkUrl' => $order->payment_deeplink_url,
            'reused' => $reused,
        ];
    }

    private function isChargeLockActive(object $order): bool
    {
        if (empty($order->payment_charge_in_progress_at)) {
            return false;
        }

        return CarbonImmutable::parse((string) $order->payment_charge_in_progress_at)
            ->greaterThan(CarbonImmutable::now()->subSeconds(self::LOCK_TTL_SECONDS));
    }
}
