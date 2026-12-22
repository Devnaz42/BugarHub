<?php

namespace App\Http\Controllers\Api\Webhook;

use App\Http\Controllers\Controller;
use App\Services\Membership\MembershipOrderService;
use App\Services\Midtrans\MidtransClient;
use Carbon\CarbonImmutable;
use Illuminate\Http\JsonResponse;
use Illuminate\Http\Request;
use Illuminate\Support\Facades\DB;

class MidtransWebhookController extends Controller
{
    private const LOCK_TTL_SECONDS = 30;

    public function __construct(
        private readonly MidtransClient $midtrans,
        private readonly MembershipOrderService $membershipOrders,
    ) {}

    public function handle(Request $request): JsonResponse
    {
        $payload = $request->all();

        $midtransOrderId = (string) ($payload['order_id'] ?? '');
        $statusCode = (string) ($payload['status_code'] ?? '');
        $grossAmount = (string) ($payload['gross_amount'] ?? '');
        $signatureKey = strtolower((string) ($payload['signature_key'] ?? ''));
        $transactionStatus = (string) ($payload['transaction_status'] ?? '');
        $fraudStatus = (string) ($payload['fraud_status'] ?? '');
        $transactionId = (string) ($payload['transaction_id'] ?? $midtransOrderId);

        if ($midtransOrderId === '' || $statusCode === '' || $grossAmount === '' || $signatureKey === '') {
            return response()->json(['message' => 'Field verifikasi webhook tidak lengkap.'], 400);
        }

        $verifiedPayload = $payload;
        $expectedSignature = $this->midtrans->computeSignature($midtransOrderId, $statusCode, $grossAmount);

        if (! hash_equals($expectedSignature, $signatureKey)) {
            // Fallback verifikasi langsung ke API status Midtrans bila format gross_amount berbeda.
            $statusRes = $this->midtrans->getStatus($midtransOrderId);
            $statusData = $statusRes['data'];

            if (! $statusRes['ok'] || empty($statusData['transaction_status'])) {
                return response()->json(['message' => 'Signature webhook Midtrans tidak valid.'], 403);
            }

            $verifiedPayload = $statusData;
        }

        $effectiveStatus = (string) ($verifiedPayload['transaction_status'] ?? $transactionStatus);
        $effectiveFraudStatus = (string) ($verifiedPayload['fraud_status'] ?? $fraudStatus);
        $effectiveGrossAmount = (float) ($verifiedPayload['gross_amount'] ?? $grossAmount);
        $effectiveTransactionId = (string) ($verifiedPayload['transaction_id'] ?? $transactionId);

        $order = DB::table('membership_orders')
            ->select(['id', 'midtrans_order_id', 'payment_status', 'order_status', 'payment_charge_in_progress_at'])
            ->where('midtrans_order_id', $midtransOrderId)
            ->first();

        if (! $order) {
            return response()->json(['received' => true, 'ignored' => true]);
        }

        $isPaid = $effectiveStatus === 'settlement'
            || ($effectiveStatus === 'capture' && $effectiveFraudStatus === 'accept');

        if ($isPaid) {
            $this->membershipOrders->finalizeOrderPayment(
                (string) $order->id,
                'midtrans',
                $effectiveTransactionId,
                $effectiveGrossAmount,
                $verifiedPayload
            );

            return response()->json(['received' => true, 'status' => 'paid']);
        }

        $isCurrentPending = (string) $order->midtrans_order_id === $midtransOrderId
            && (string) $order->payment_status === 'pending'
            && (string) $order->order_status === 'pending';

        if ($isCurrentPending && $effectiveStatus === 'expire') {
            $updated = DB::table('membership_orders')
                ->where('id', $order->id)
                ->where('payment_status', 'pending')
                ->where('midtrans_order_id', $midtransOrderId)
                ->whereNull('payment_charge_in_progress_at')
                ->update([
                    'payment_status' => 'expired',
                    'order_status' => 'expired',
                    'updated_at' => now()->toIso8601String(),
                ]);

            return response()->json([
                'received' => true,
                'status' => $updated > 0 ? 'expired' : 'ignored',
            ]);
        }

        $isSwitching = ! empty($order->payment_charge_in_progress_at)
            && CarbonImmutable::parse((string) $order->payment_charge_in_progress_at)
                ->greaterThan(CarbonImmutable::now()->subSeconds(self::LOCK_TTL_SECONDS));

        if ($isCurrentPending && in_array($effectiveStatus, ['cancel', 'deny'], true)) {
            if ($isSwitching) {
                return response()->json([
                    'received' => true,
                    'ignored' => 'charge_switch_in_progress',
                ]);
            }

            $updated = DB::table('membership_orders')
                ->where('id', $order->id)
                ->where('payment_status', 'pending')
                ->where('midtrans_order_id', $midtransOrderId)
                ->whereNull('payment_charge_in_progress_at')
                ->update([
                    'payment_status' => 'cancelled',
                    'order_status' => 'cancelled',
                    'updated_at' => now()->toIso8601String(),
                ]);

            return response()->json([
                'received' => true,
                'status' => $updated > 0 ? 'cancelled' : 'ignored',
            ]);
        }

        return response()->json([
            'received' => true,
            'status' => $effectiveStatus !== '' ? $effectiveStatus : 'acknowledged',
        ]);
    }
}
