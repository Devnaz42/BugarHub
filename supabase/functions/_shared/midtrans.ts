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

export function getMidtransSignatureKey() {
  const signatureKey = Deno.env.get("MIDTRANS_SIGNATURE_KEY")?.trim();
  return signatureKey || getMidtransServerKey();
}

export function getMidtransAuthHeader() {
  return `Basic ${btoa(`${getMidtransServerKey()}:`)}`;
}

export async function midtransRequest(
  path: string,
  method = "POST",
  body?: Record<string, unknown>,
) {
  const headers: Record<string, string> = {
    Accept: "application/json",
    Authorization: getMidtransAuthHeader(),
  };

  if (body) {
    headers["Content-Type"] = "application/json";
  }

  const response = await fetch(`${getMidtransBaseUrl()}${path}`, {
    method,
    headers,
    ...(body ? { body: JSON.stringify(body) } : {}),
  });

  const rawText = await response.text().catch(() => "");
  let data: Record<string, unknown> = {};
  if (rawText) {
    try {
      data = JSON.parse(rawText) as Record<string, unknown>;
    } catch {
      data = { rawText };
    }
  }

  return { ok: response.ok, status: response.status, data, rawText };
}

export interface MidtransCancelResult {
  ok: boolean;
  alreadyPaid?: boolean;
  expired?: boolean;
  midtransStatus?: string | null;
  statusCode?: string | null;
  message: string;
}

export async function cancelMidtransTransaction(
  midtransOrderId: string,
): Promise<MidtransCancelResult> {
  if (!midtransOrderId) {
    return { ok: true, message: "Tidak ada transaksi Midtrans aktif." };
  }

  try {
    const {
      status: cancelHttpStatus,
      data,
      rawText,
    } = await midtransRequest(
      `/v2/${encodeURIComponent(midtransOrderId)}/cancel`,
      "POST",
    );

    const cancelCode = String(data?.status_code || "");
    const txStatus = String(data?.transaction_status || "");

    if (cancelCode === "200" || txStatus === "cancel") {
      return {
        ok: true,
        midtransStatus: txStatus || "cancel",
        statusCode: cancelCode || "200",
        message: "Transaksi Midtrans berhasil dibatalkan.",
      };
    }

    const {
      ok: statusOk,
      status: statusHttpStatus,
      data: statusData,
    } = await midtransRequest(
      `/v2/${encodeURIComponent(midtransOrderId)}/status`,
      "GET",
    );

    const currentStatus = String(statusData?.transaction_status || "");
    const fraudStatus = String(statusData?.fraud_status || "");

    if (statusOk && currentStatus === "cancel") {
      return {
        ok: true,
        midtransStatus: "cancel",
        statusCode: String(statusData?.status_code || cancelCode || "200"),
        message: "Transaksi Midtrans sudah dibatalkan.",
      };
    }

    if (
      statusOk &&
      (currentStatus === "settlement" ||
        (currentStatus === "capture" && fraudStatus === "accept"))
    ) {
      return {
        ok: false,
        alreadyPaid: true,
        midtransStatus: currentStatus,
        statusCode: String(statusData?.status_code || cancelCode),
        message:
          "Pembayaran sudah diterima oleh Midtrans sehingga pesanan tidak dapat dibatalkan.",
      };
    }

    if (statusOk && currentStatus === "expire") {
      return {
        ok: false,
        expired: true,
        midtransStatus: "expire",
        statusCode: String(statusData?.status_code || cancelCode),
        message: "Transaksi Midtrans sudah kedaluwarsa.",
      };
    }

    console.warn("Midtrans /cancel did not confirm cancellation", {
      midtransOrderId,
      cancelHttpStatus,
      cancelCode,
      txStatus,
      statusHttpStatus,
      currentStatus,
      errorMessage:
        data?.status_message ||
        data?.error ||
        data?.error_messages ||
        rawText.slice(0, 200),
    });

    const detailMessage =
      typeof data?.status_message === "string"
        ? data.status_message
        : typeof data?.error === "string"
          ? data.error
          : Array.isArray(data?.error_messages)
            ? data.error_messages.join(", ")
            : rawText
              ? rawText.slice(0, 200)
              : "Midtrans belum mengonfirmasi pembatalan transaksi.";

    return {
      ok: false,
      midtransStatus: currentStatus || txStatus || null,
      statusCode: cancelCode || String(cancelHttpStatus || ""),
      message: detailMessage,
    };
  } catch (error) {
    return {
      ok: false,
      message:
        error instanceof Error
          ? `Gagal menghubungi Midtrans untuk pembatalan: ${error.message}`
          : "Gagal menghubungi Midtrans untuk pembatalan.",
    };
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
