import { createClient } from "npm:@supabase/supabase-js@2";
import {
  buildChargePayload,
  cancelMidtransTransaction,
  corsHeaders,
  extractMidtransPaymentInfo,
  jsonResponse,
  midtransRequest,
  normalizePaymentChannel,
  SUPPORTED_CORE_API_CHANNELS,
} from "../_shared/midtrans.ts";

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  try {
    const authHeader = req.headers.get("Authorization");
    if (!authHeader) {
      return jsonResponse({ error: "Authorization header diperlukan." }, 401);
    }

    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const supabaseServiceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");

    if (!supabaseUrl || !supabaseAnonKey || !supabaseServiceRoleKey) {
      return jsonResponse(
        { error: "Konfigurasi environment Supabase belum lengkap." },
        500,
      );
    }

    const supabaseUser = createClient(supabaseUrl, supabaseAnonKey, {
      global: { headers: { Authorization: authHeader } },
    });

    const {
      data: { user },
      error: authError,
    } = await supabaseUser.auth.getUser();

    if (authError || !user) {
      return jsonResponse({ error: "Sesi pengguna tidak valid." }, 401);
    }

    const payload = await req.json().catch(() => ({}));
    const action = String(payload?.action || "charge").trim().toLowerCase();
    const orderId = String(payload?.orderId || "").trim();
    const channel = normalizePaymentChannel(payload?.channel || "");
    const callbackUrl =
      typeof payload?.callbackUrl === "string" && payload.callbackUrl.trim()
        ? payload.callbackUrl.trim()
        : undefined;

    if (!orderId) {
      return jsonResponse({ error: "orderId wajib diisi." }, 400);
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey);

    const { data: order, error: orderError } = await supabaseAdmin
      .from("membership_orders")
      .select(
        "id, member_id, total, payment_method, payment_status, order_status, expires_at, midtrans_order_id, midtrans_transaction_id, payment_channel, payment_qr_url, payment_qr_string, payment_va_number, payment_biller_code, payment_bill_key, payment_deeplink_url",
      )
      .eq("id", orderId)
      .eq("member_id", user.id)
      .maybeSingle();

    if (orderError || !order) {
      return jsonResponse(
        { error: "Pesanan tidak ditemukan atau bukan milik akun ini." },
        404,
      );
    }

    if (action === "sync") {
      if (order.payment_status === "paid" && order.order_status === "paid") {
        return jsonResponse({ synced: true, paymentStatus: "paid" });
      }

      if (
        order.payment_status !== "pending" ||
        order.order_status !== "pending" ||
        !order.midtrans_order_id
      ) {
        return jsonResponse({
          synced: false,
          paymentStatus: order.payment_status,
        });
      }

      const { ok: statusOk, data: statusData } = await midtransRequest(
        `/v2/${encodeURIComponent(order.midtrans_order_id)}/status`,
        "GET",
      );

      if (!statusOk || !statusData?.transaction_status) {
        return jsonResponse({
          synced: false,
          paymentStatus: order.payment_status,
        });
      }

      const txStatus = String(statusData.transaction_status || "");
      const txFraud = String(statusData.fraud_status || "");
      const isPaid =
        txStatus === "settlement" ||
        (txStatus === "capture" && txFraud === "accept");

      if (isPaid) {
        const { error: finalizeError } = await supabaseAdmin.rpc(
          "finalize_membership_order_payment",
          {
            p_order_id: order.id,
            p_provider: "midtrans",
            p_provider_reference: String(
              statusData.transaction_id || order.midtrans_order_id,
            ),
            p_amount: Number(statusData.gross_amount || order.total),
            p_provider_payload: statusData,
          },
        );

        if (finalizeError) {
          return jsonResponse({ error: finalizeError.message }, 500);
        }

        return jsonResponse({ synced: true, paymentStatus: "paid" });
      }

      if (txStatus === "expire") {
        await supabaseAdmin
          .from("membership_orders")
          .update({
            payment_status: "expired",
            order_status: "expired",
            updated_at: new Date().toISOString(),
          })
          .eq("id", order.id)
          .eq("payment_status", "pending");

        return jsonResponse({ synced: true, paymentStatus: "expired" });
      }

      if (txStatus === "cancel" || txStatus === "deny") {
        await supabaseAdmin
          .from("membership_orders")
          .update({
            payment_status: "cancelled",
            order_status: "cancelled",
            updated_at: new Date().toISOString(),
          })
          .eq("id", order.id)
          .eq("payment_status", "pending");

        return jsonResponse({ synced: true, paymentStatus: "cancelled" });
      }

      return jsonResponse({
        synced: true,
        paymentStatus: order.payment_status,
        midtransStatus: txStatus,
      });
    }

    if (!channel) {
      return jsonResponse(
        { error: "channel pembayaran wajib diisi." },
        400,
      );
    }

    if (!SUPPORTED_CORE_API_CHANNELS.has(channel)) {
      return jsonResponse(
        {
          error: `Channel "${channel.toUpperCase()}" belum didukung oleh Midtrans Core API standar. Silakan pilih QRIS, BCA, Mandiri, BRI, BNI, Permata, CIMB, GoPay, atau ShopeePay.`,
        },
        400,
      );
    }

    if (order.payment_status !== "pending" || order.order_status !== "pending") {
      return jsonResponse(
        { error: "Pesanan tidak berada dalam status menunggu pembayaran." },
        400,
      );
    }

    const expiresAtMs = Date.parse(order.expires_at || "");
    if (Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now()) {
      return jsonResponse({ error: "Pesanan sudah kedaluwarsa." }, 400);
    }

    const hasExistingChargeForChannel =
      order.payment_channel === channel &&
      Boolean(order.midtrans_order_id) &&
      Boolean(
        order.payment_qr_url ||
          order.payment_qr_string ||
          order.payment_va_number ||
          order.payment_bill_key ||
          order.payment_deeplink_url,
      );

    if (hasExistingChargeForChannel) {
      return jsonResponse({
        orderId: order.id,
        midtransOrderId: order.midtrans_order_id,
        channel: order.payment_channel,
        transactionId: order.midtrans_transaction_id,
        qrUrl: order.payment_qr_url,
        qrString: order.payment_qr_string,
        vaNumber: order.payment_va_number,
        billerCode: order.payment_biller_code,
        billKey: order.payment_bill_key,
        deeplinkUrl: order.payment_deeplink_url,
        reused: true,
      });
    }

    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("full_name, email, phone")
      .eq("id", user.id)
      .maybeSingle();

    const remainingMinutes = Number.isFinite(expiresAtMs)
      ? Math.max(1, Math.ceil((expiresAtMs - Date.now()) / 60000))
      : 15;

    const compactOrderId = String(order.id).replace(/-/g, "");
    const nextMidtransOrderId = `${compactOrderId}-${Date.now().toString(36)}`;
    const previousMidtransOrderId = order.midtrans_order_id;

    const chargeBody = buildChargePayload({
      midtransOrderId: nextMidtransOrderId,
      grossAmount: Math.round(Number(order.total)),
      channel,
      customer: {
        firstName: profile?.full_name || "Member BugarHub",
        email: profile?.email || user.email || undefined,
        phone: profile?.phone || undefined,
      },
      expiryMinutes: remainingMinutes,
      callbackUrl,
    });

    const { data: chargeResult } = await midtransRequest(
      "/v2/charge",
      "POST",
      chargeBody,
    );

    const statusCode = String(chargeResult?.status_code || "");
    if (!statusCode.startsWith("2")) {
      return jsonResponse(
        {
          error:
            chargeResult?.status_message ||
            "Midtrans menolak permintaan pembuatan pembayaran.",
          midtransStatusCode: statusCode || null,
        },
        400,
      );
    }

    const paymentInfo = extractMidtransPaymentInfo(chargeResult);

    const { error: updateError } = await supabaseAdmin
      .from("membership_orders")
      .update({
        midtrans_order_id: nextMidtransOrderId,
        midtrans_transaction_id: paymentInfo.transactionId,
        payment_channel: channel,
        payment_qr_url: paymentInfo.qrUrl,
        payment_qr_string: paymentInfo.qrString,
        payment_va_number: paymentInfo.vaNumber,
        payment_biller_code: paymentInfo.billerCode,
        payment_bill_key: paymentInfo.billKey,
        payment_deeplink_url: paymentInfo.deeplinkUrl,
        payment_charge_updated_at: new Date().toISOString(),
      })
      .eq("id", order.id)
      .eq("payment_status", "pending");

    if (updateError) {
      return jsonResponse(
        {
          error: `Pembayaran dibuat di Midtrans tetapi gagal disimpan: ${updateError.message}`,
        },
        500,
      );
    }

    // Batalkan charge Midtrans sebelumnya setelah DB menunjuk ke midtrans_order_id baru
    // agar webhook cancel dari charge lama tidak membatalkan order aktif.
    if (previousMidtransOrderId && previousMidtransOrderId !== nextMidtransOrderId) {
      await cancelMidtransTransaction(previousMidtransOrderId);
    }

    return jsonResponse({
      orderId: order.id,
      midtransOrderId: nextMidtransOrderId,
      channel,
      transactionId: paymentInfo.transactionId,
      qrUrl: paymentInfo.qrUrl,
      qrString: paymentInfo.qrString,
      vaNumber: paymentInfo.vaNumber,
      billerCode: paymentInfo.billerCode,
      billKey: paymentInfo.billKey,
      deeplinkUrl: paymentInfo.deeplinkUrl,
      reused: false,
    });
  } catch (error) {
    console.error("charge-midtrans error:", error);
    return jsonResponse(
      {
        error:
          error instanceof Error
            ? error.message
            : "Terjadi kesalahan saat memproses pembayaran Midtrans.",
      },
      500,
    );
  }
});
