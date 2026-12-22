<?php

namespace App\Services\Midtrans;

use App\Exceptions\ApiBusinessException;
use Illuminate\Support\Facades\Http;
use Throwable;

class MidtransClient
{
    public const SUPPORTED_CORE_API_CHANNELS = [
        'qris',
        'bca',
        'mandiri',
        'bri',
        'bni',
        'permata',
        'cimb',
        'gopay',
        'shopeepay',
    ];

    public function baseUrl(): string
    {
        return config('services.midtrans.is_production')
            ? 'https://api.midtrans.com'
            : 'https://api.sandbox.midtrans.com';
    }

    public function serverKey(): string
    {
        $key = trim((string) config('services.midtrans.server_key', ''));

        if ($key === '') {
            throw new ApiBusinessException(
                'MIDTRANS_SERVER_KEY belum dikonfigurasi pada server.',
                500,
                'midtrans_not_configured'
            );
        }

        return $key;
    }

    public function signatureKey(): string
    {
        $signatureKey = trim((string) config('services.midtrans.signature_key', ''));

        return $signatureKey !== '' ? $signatureKey : $this->serverKey();
    }

    public function normalizeChannel(?string $channel): string
    {
        return strtolower(trim((string) $channel));
    }

    public function isSupportedChannel(string $channel): bool
    {
        return in_array($channel, self::SUPPORTED_CORE_API_CHANNELS, true);
    }

    /**
     * @param  array<string, mixed>|null  $body
     * @return array{ok: bool, status: int, data: array<string, mixed>}
     */
    public function request(string $path, string $method = 'POST', ?array $body = null): array
    {
        $pending = Http::timeout(15)
            ->acceptJson()
            ->withBasicAuth($this->serverKey(), '');

        $url = $this->baseUrl().$path;
        $methodUpper = strtoupper($method);

        $response = match ($methodUpper) {
            'GET' => $pending->get($url),
            'DELETE' => $pending->delete($url),
            default => $body !== null ? $pending->post($url, $body) : $pending->post($url),
        };

        $decoded = $response->json();

        return [
            'ok' => $response->successful(),
            'status' => $response->status(),
            'data' => is_array($decoded) ? $decoded : [],
        ];
    }

    /**
     * @return array{ok: bool, status: int, data: array<string, mixed>}
     */
    public function getStatus(string $midtransOrderId): array
    {
        return $this->request('/v2/'.rawurlencode($midtransOrderId).'/status', 'GET');
    }

    /**
     * @return array{ok: bool, alreadyPaid?: bool, expired?: bool, midtransStatus?: ?string, statusCode?: ?string, message: string}
     */
    public function cancelTransaction(string $midtransOrderId): array
    {
        if (trim($midtransOrderId) === '') {
            return ['ok' => true, 'message' => 'Tidak ada transaksi Midtrans aktif.'];
        }

        try {
            $cancelResponse = $this->request('/v2/'.rawurlencode($midtransOrderId).'/cancel', 'POST');
            $data = $cancelResponse['data'];

            $cancelCode = (string) ($data['status_code'] ?? '');
            $txStatus = (string) ($data['transaction_status'] ?? '');

            if ($cancelCode === '200' || $txStatus === 'cancel') {
                return [
                    'ok' => true,
                    'midtransStatus' => $txStatus !== '' ? $txStatus : 'cancel',
                    'statusCode' => $cancelCode !== '' ? $cancelCode : '200',
                    'message' => 'Transaksi Midtrans berhasil dibatalkan.',
                ];
            }

            $statusResponse = $this->getStatus($midtransOrderId);
            $statusData = $statusResponse['data'];
            $currentStatus = (string) ($statusData['transaction_status'] ?? '');
            $fraudStatus = (string) ($statusData['fraud_status'] ?? '');

            if ($statusResponse['ok'] && in_array($currentStatus, ['cancel', 'expire', 'deny'], true)) {
                return [
                    'ok' => true,
                    'midtransStatus' => $currentStatus,
                    'statusCode' => (string) ($statusData['status_code'] ?? ($cancelCode ?: '200')),
                    'message' => 'Transaksi Midtrans sudah tidak aktif.',
                ];
            }

            if ($statusResponse['ok'] && ($currentStatus === 'settlement' || ($currentStatus === 'capture' && $fraudStatus === 'accept'))) {
                return [
                    'ok' => false,
                    'alreadyPaid' => true,
                    'midtransStatus' => $currentStatus,
                    'statusCode' => (string) ($statusData['status_code'] ?? $cancelCode),
                    'message' => 'Pembayaran sudah diterima oleh Midtrans sehingga pesanan tidak dapat dibatalkan.',
                ];
            }

            // Pada beberapa channel Midtrans Core API (seperti QRIS), endpoint /cancel
            // dapat mengembalikan 500/412 untuk transaksi pending; gunakan /expire sebagai fallback resmi.
            if ($statusResponse['ok'] && $currentStatus === 'pending') {
                $expireResponse = $this->request('/v2/'.rawurlencode($midtransOrderId).'/expire', 'POST');
                $expireData = $expireResponse['data'];
                $expireCode = (string) ($expireData['status_code'] ?? '');
                $expireStatus = (string) ($expireData['transaction_status'] ?? '');

                if ($expireCode === '407' || $expireCode === '200' || $expireStatus === 'expire') {
                    return [
                        'ok' => true,
                        'midtransStatus' => $expireStatus !== '' ? $expireStatus : 'expire',
                        'statusCode' => $expireCode !== '' ? $expireCode : '407',
                        'message' => 'Transaksi Midtrans berhasil dibatalkan.',
                    ];
                }
            }

            return [
                'ok' => false,
                'midtransStatus' => $currentStatus !== '' ? $currentStatus : ($txStatus !== '' ? $txStatus : null),
                'statusCode' => $cancelCode !== '' ? $cancelCode : null,
                'message' => is_string($data['status_message'] ?? null)
                    ? $data['status_message']
                    : 'Midtrans belum mengonfirmasi pembatalan transaksi.',
            ];
        } catch (Throwable $e) {
            return [
                'ok' => false,
                'message' => 'Gagal menghubungi Midtrans untuk pembatalan: '.$e->getMessage(),
            ];
        }
    }

    /**
     * @param  array{firstName: string, email?: ?string, phone?: ?string}  $customer
     * @return array<string, mixed>
     */
    public function buildChargePayload(
        string $midtransOrderId,
        int $grossAmount,
        string $channel,
        array $customer,
        int $expiryMinutes,
        ?string $callbackUrl = null,
    ): array {
        $customerDetails = [
            'first_name' => $customer['firstName'] ?: 'Member BugarHub',
        ];
        if (! empty($customer['email'])) {
            $customerDetails['email'] = $customer['email'];
        }
        if (! empty($customer['phone'])) {
            $customerDetails['phone'] = $customer['phone'];
        }

        $basePayload = [
            'transaction_details' => [
                'order_id' => $midtransOrderId,
                'gross_amount' => $grossAmount,
            ],
            'customer_details' => $customerDetails,
            'custom_expiry' => [
                'expiry_duration' => max(1, min(15, $expiryMinutes)),
                'unit' => 'minute',
            ],
        ];

        return match ($channel) {
            'qris' => array_merge($basePayload, [
                'payment_type' => 'qris',
                'qris' => [
                    'acquirer' => trim((string) config('services.midtrans.qris_acquirer', 'gopay')) ?: 'gopay',
                ],
            ]),
            'bca', 'bni', 'bri', 'cimb' => array_merge($basePayload, [
                'payment_type' => 'bank_transfer',
                'bank_transfer' => ['bank' => $channel],
            ]),
            'permata' => array_merge($basePayload, [
                'payment_type' => 'permata',
            ]),
            'mandiri' => array_merge($basePayload, [
                'payment_type' => 'echannel',
                'echannel' => [
                    'bill_info1' => 'Pembayaran:',
                    'bill_info2' => 'BugarHub Membership',
                ],
            ]),
            'gopay' => array_merge($basePayload, [
                'payment_type' => 'gopay',
                'gopay' => array_filter([
                    'enable_callback' => filled($callbackUrl),
                    'callback_url' => $callbackUrl,
                ], static fn ($value) => $value !== null),
            ]),
            'shopeepay' => array_merge($basePayload, [
                'payment_type' => 'shopeepay',
                'shopeepay' => [
                    'callback_url' => $callbackUrl ?: 'https://bugarhub.app/membership/success',
                ],
            ]),
            default => throw new ApiBusinessException(
                sprintf(
                    'Channel pembayaran "%s" belum didukung pada Midtrans Core API standar. Gunakan QRIS, BCA, Mandiri, BRI, BNI, Permata, CIMB, GoPay, atau ShopeePay.',
                    strtoupper($channel)
                ),
                400,
                'unsupported_channel'
            ),
        };
    }

    /**
     * @param  array<string, mixed>  $chargeResult
     * @return array<string, ?string>
     */
    public function extractPaymentInfo(array $chargeResult): array
    {
        $actions = is_array($chargeResult['actions'] ?? null) ? $chargeResult['actions'] : [];
        $vaNumbers = is_array($chargeResult['va_numbers'] ?? null) ? $chargeResult['va_numbers'] : [];

        $qrUrl = null;
        $deeplinkUrl = null;

        foreach ($actions as $action) {
            if (! is_array($action)) {
                continue;
            }
            $name = (string) ($action['name'] ?? '');
            $url = isset($action['url']) ? (string) $action['url'] : null;

            if ($qrUrl === null && in_array($name, ['generate-qr-code', 'generate-qr-code-v2'], true)) {
                $qrUrl = $url;
            }
            if ($deeplinkUrl === null && $name === 'deeplink-redirect') {
                $deeplinkUrl = $url;
            }
        }

        $vaNumber = null;
        if (isset($vaNumbers[0]['va_number']) && is_string($vaNumbers[0]['va_number'])) {
            $vaNumber = $vaNumbers[0]['va_number'];
        } elseif (isset($chargeResult['permata_va_number']) && is_string($chargeResult['permata_va_number'])) {
            $vaNumber = $chargeResult['permata_va_number'];
        }

        return [
            'transactionId' => is_string($chargeResult['transaction_id'] ?? null) ? $chargeResult['transaction_id'] : null,
            'qrUrl' => $qrUrl,
            'qrString' => is_string($chargeResult['qr_string'] ?? null) ? $chargeResult['qr_string'] : null,
            'vaNumber' => $vaNumber,
            'billerCode' => is_string($chargeResult['biller_code'] ?? null) ? $chargeResult['biller_code'] : null,
            'billKey' => is_string($chargeResult['bill_key'] ?? null) ? $chargeResult['bill_key'] : null,
            'deeplinkUrl' => $deeplinkUrl,
        ];
    }

    public function computeSignature(string $orderId, string $statusCode, string $grossAmount, ?string $secret = null): string
    {
        return hash('sha512', $orderId.$statusCode.$grossAmount.($secret ?? $this->signatureKey()));
    }
}
