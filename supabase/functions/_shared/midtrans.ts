export const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers":
    "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      ...corsHeaders,
      "Content-Type": "application/json",
    },
  });
}

export function getMidtransBaseUrl() {
  const isProd = Deno.env.get("MIDTRANS_IS_PRODUCTION") === "true";
  return isProd
    ? "https://api.midtrans.com"
    : "https://api.sandbox.midtrans.com";
}

export function getMidtransServerKey() {
  const serverKey = Deno.env.get("MIDTRANS_SERVER_KEY")?.trim();
  if (!serverKey) {
    throw new Error("MIDTRANS_SERVER_KEY belum dikonfigurasi pada Supabase Secrets.");
  }
  return serverKey;
}

export function getMidtransAuthHeader() {
  return `Basic ${btoa(`${getMidtransServerKey()}:`)}`;
}

export async function midtransRequest(
  path: string,
  method = "POST",
  body?: Record<string, unknown>,
) {
  const response = await fetch(`${getMidtransBaseUrl()}${path}`, {
    method,
    headers: {
      Accept: "application/json",
      "Content-Type": "application/json",
      Authorization: getMidtransAuthHeader(),
    },
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const data = await response.json().catch(() => ({}));
  return { ok: response.ok, status: response.status, data };
}

export async function cancelMidtransTransaction(midtransOrderId: string) {
  if (!midtransOrderId) return;
  try {
    await midtransRequest(
      `/v2/${encodeURIComponent(midtransOrderId)}/cancel`,
      "POST",
    );
  } catch (error) {
    console.warn("Gagal membatalkan transaksi lama di Midtrans:", error);
  }
}

export function normalizePaymentChannel(channel: string) {
  return String(channel || "").trim().toLowerCase();
}

export const SUPPORTED_CORE_API_CHANNELS = new Set([
  "qris",
  "bca",
  "mandiri",
  "bri",
  "bni",
  "permata",
  "cimb",
  "gopay",
  "shopeepay",
]);

export function buildChargePayload({
  midtransOrderId,
  grossAmount,
  channel,
  customer,
  expiryMinutes,
  callbackUrl,
}: {
  midtransOrderId: string;
  grossAmount: number;
  channel: string;
  customer: { firstName: string; email?: string; phone?: string };
  expiryMinutes: number;
  callbackUrl?: string;
}) {
  const basePayload: Record<string, unknown> = {
    transaction_details: {
      order_id: midtransOrderId,
      gross_amount: grossAmount,
    },
    customer_details: {
      first_name: customer.firstName || "Member BugarHub",
      ...(customer.email ? { email: customer.email } : {}),
      ...(customer.phone ? { phone: customer.phone } : {}),
    },
    custom_expiry: {
      expiry_duration: Math.max(1, Math.min(15, expiryMinutes)),
      unit: "minute",
    },
  };

  switch (channel) {
    case "qris": {
      const acquirer = Deno.env.get("MIDTRANS_QRIS_ACQUIRER")?.trim() || "gopay";
      return {
        ...basePayload,
        payment_type: "qris",
        qris: { acquirer },
      };
    }

    case "bca":
    case "bni":
    case "bri":
    case "cimb":
      return {
        ...basePayload,
        payment_type: "bank_transfer",
        bank_transfer: { bank: channel },
      };

    case "permata":
      return {
        ...basePayload,
        payment_type: "permata",
      };

    case "mandiri":
      return {
        ...basePayload,
        payment_type: "echannel",
        echannel: {
          bill_info1: "Pembayaran:",
          bill_info2: "BugarHub Membership",
        },
      };

    case "gopay":
      return {
        ...basePayload,
        payment_type: "gopay",
        gopay: {
          enable_callback: Boolean(callbackUrl),
          ...(callbackUrl ? { callback_url: callbackUrl } : {}),
        },
      };

    case "shopeepay":
      return {
        ...basePayload,
        payment_type: "shopeepay",
        shopeepay: {
          callback_url:
            callbackUrl || "https://bugarhub.app/membership/success",
        },
      };

    default:
      throw new Error(
        `Channel pembayaran "${channel.toUpperCase()}" belum didukung pada Midtrans Core API standar. Gunakan QRIS, BCA, Mandiri, BRI, BNI, Permata, CIMB, GoPay, atau ShopeePay.`,
      );
  }
}

export function extractMidtransPaymentInfo(
  chargeResult: Record<string, unknown>,
) {
  const actions = Array.isArray(chargeResult.actions)
    ? (chargeResult.actions as Array<{ name?: string; url?: string }>)
    : [];

  const vaNumbers = Array.isArray(chargeResult.va_numbers)
    ? (chargeResult.va_numbers as Array<{ bank?: string; va_number?: string }>)
    : [];

  const qrAction = actions.find(
    (action) =>
      action.name === "generate-qr-code" ||
      action.name === "generate-qr-code-v2",
  );

  const deeplinkAction = actions.find(
    (action) => action.name === "deeplink-redirect",
  );

  return {
    transactionId:
      typeof chargeResult.transaction_id === "string"
        ? chargeResult.transaction_id
        : null,
    qrUrl: qrAction?.url || null,
    qrString:
      typeof chargeResult.qr_string === "string"
        ? chargeResult.qr_string
        : null,
    vaNumber:
      vaNumbers[0]?.va_number ||
      (typeof chargeResult.permata_va_number === "string"
        ? chargeResult.permata_va_number
        : null),
    billerCode:
      typeof chargeResult.biller_code === "string"
        ? chargeResult.biller_code
        : null,
    billKey:
      typeof chargeResult.bill_key === "string" ? chargeResult.bill_key : null,
    deeplinkUrl: deeplinkAction?.url || null,
  };
}

export async function computeMidtransSignature(
  orderId: string,
  statusCode: string,
  grossAmount: string,
  serverKey: string,
) {
  const raw = `${orderId}${statusCode}${grossAmount}${serverKey}`;
  const encoded = new TextEncoder().encode(raw);
  const hashBuffer = await crypto.subtle.digest("SHA-512", encoded);
  return Array.from(new Uint8Array(hashBuffer))
    .map((byte) => byte.toString(16).padStart(2, "0"))
    .join("");
}
