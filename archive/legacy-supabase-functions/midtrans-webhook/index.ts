import { createClient } from "npm:@supabase/supabase-js@2";
import {
  computeMidtransSignature,
  getMidtransSignatureKey,
  jsonResponse,
  midtransRequest,
} from "../_shared/midtrans.ts";

Deno.serve(async (req) => {
  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  try {
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !supabaseServiceRoleKey) {
      return jsonResponse(
        { error: "Konfigurasi environment Supabase belum lengkap." },
        500,
      );
    }

    const payload = await req.json().catch(() => null);
    if (!payload || typeof payload !== "object") {
      return jsonResponse({ error: "Payload webhook tidak valid." }, 400);
    }

    const midtransOrderId = String(payload.order_id || "");
    const statusCode = String(payload.status_code || "");
    const grossAmount = String(payload.gross_amount || "");
    const signatureKey = String(payload.signature_key || "").toLowerCase();
    const transactionStatus = String(payload.transaction_status || "");
    const fraudStatus = String(payload.fraud_status || "");
    const transactionId = String(payload.transaction_id || midtransOrderId);

    if (!midtransOrderId || !statusCode || !grossAmount || !signatureKey) {
      return jsonResponse({ error: "Field verifikasi webhook tidak lengkap." }, 400);
    }

    let verifiedPayload = payload;
    const signatureSecret = getMidtransSignatureKey();
    const expectedSignature = await computeMidtransSignature(
      midtransOrderId,
      statusCode,
      grossAmount,
      signatureSecret,
    );

    if (signatureKey !== expectedSignature) {
      console.warn("Midtrans webhook signature mismatch, verifying via /v2/status", {
        midtransOrderId,
        statusCode,
        grossAmount,
        grossAmountType: typeof payload.gross_amount,
        statusCodeType: typeof payload.status_code,
        receivedPrefix: signatureKey.slice(0, 12),
        expectedPrefix: expectedSignature.slice(0, 12),
      });

      const { ok: statusOk, data: statusData } = await midtransRequest(
        `/v2/${encodeURIComponent(midtransOrderId)}/status`,
        "GET",
      );

      if (!statusOk || !statusData?.transaction_status) {
        return jsonResponse({ error: "Signature webhook Midtrans tidak valid." }, 403);
      }

      verifiedPayload = statusData;
    }

    const effectiveStatus = String(
      verifiedPayload.transaction_status || transactionStatus,
    );
    const effectiveFraudStatus = String(
      verifiedPayload.fraud_status || fraudStatus,
    );
    const effectiveGrossAmount = String(
      verifiedPayload.gross_amount || grossAmount,
    );
    const effectiveTransactionId = String(
      verifiedPayload.transaction_id || transactionId,
    );

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey);

    const { data: order, error: findError } = await supabaseAdmin
      .from("membership_orders")
      .select(
        "id, midtrans_order_id, payment_status, order_status, payment_charge_in_progress_at",
      )
      .eq("midtrans_order_id", midtransOrderId)
      .maybeSingle();

    if (findError) {
      return jsonResponse({ error: findError.message }, 500);
    }

    if (!order) {
      // Abaikan secara aman jika notifikasi berasal dari charge lama yang sudah terganti.
      return jsonResponse({ received: true, ignored: true });
    }

    const isPaid =
      effectiveStatus === "settlement" ||
      (effectiveStatus === "capture" && effectiveFraudStatus === "accept");

    if (isPaid) {
      const { error: finalizeError } = await supabaseAdmin.rpc(
        "finalize_membership_order_payment",
        {
          p_order_id: order.id,
          p_provider: "midtrans",
          p_provider_reference: effectiveTransactionId,
          p_amount: Number(effectiveGrossAmount),
          p_provider_payload: verifiedPayload,
        },
      );

      if (finalizeError) {
        console.error("finalize_membership_order_payment failed:", finalizeError);
        return jsonResponse({ error: finalizeError.message }, 500);
      }

      return jsonResponse({ received: true, status: "paid" });
    }

    const isCurrentPending =
      order.midtrans_order_id === midtransOrderId &&
      order.payment_status === "pending" &&
      order.order_status === "pending";

    if (isCurrentPending && effectiveStatus === "expire") {
      const { data: expiredRow } = await supabaseAdmin
        .from("membership_orders")
        .update({
          payment_status: "expired",
          order_status: "expired",
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id)
        .eq("payment_status", "pending")
        .eq("midtrans_order_id", midtransOrderId)
        .is("payment_charge_in_progress_at", null)
        .select("id")
        .maybeSingle();

      return jsonResponse({
        received: true,
        status: expiredRow ? "expired" : "ignored",
      });
    }

    const lockTimestampMs = order.payment_charge_in_progress_at
      ? Date.parse(order.payment_charge_in_progress_at)
      : NaN;
    const isChargeSwitchingInProgress =
      Number.isFinite(lockTimestampMs) &&
      lockTimestampMs > Date.now() - 30_000;

    if (
      isCurrentPending &&
      (effectiveStatus === "cancel" || effectiveStatus === "deny")
    ) {
      if (isChargeSwitchingInProgress) {
        return jsonResponse({
          received: true,
          ignored: "charge_switch_in_progress",
        });
      }

      const { data: cancelledRow } = await supabaseAdmin
        .from("membership_orders")
        .update({
          payment_status: "cancelled",
          order_status: "cancelled",
          updated_at: new Date().toISOString(),
        })
        .eq("id", order.id)
        .eq("payment_status", "pending")
        .eq("midtrans_order_id", midtransOrderId)
        .is("payment_charge_in_progress_at", null)
        .select("id")
        .maybeSingle();

      return jsonResponse({
        received: true,
        status: cancelledRow ? "cancelled" : "ignored",
      });
    }

    return jsonResponse({
      received: true,
      status: effectiveStatus || "acknowledged",
    });
  } catch (error) {
    console.error("midtrans-webhook error:", error);
    return jsonResponse(
      {
        error:
          error instanceof Error
            ? error.message
            : "Terjadi kesalahan saat memproses webhook Midtrans.",
      },
      500,
    );
  }
});
