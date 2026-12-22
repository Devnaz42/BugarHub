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

const LOCK_TTL_MS = 30_000;

const ORDER_SELECT_COLUMNS =
  "id, member_id, total, payment_method, payment_status, order_status, expires_at, midtrans_order_id, midtrans_transaction_id, payment_channel, payment_qr_url, payment_qr_string, payment_va_number, payment_biller_code, payment_bill_key, payment_deeplink_url, payment_charge_in_progress_at";

function buildChargeResponseFromOrder(
  order: Record<string, unknown>,
  reused: boolean,
) {
  return {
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
    reused,
  };
}

function hasCachedInstructionForChannel(
  order: Record<string, unknown>,
  channel: string,
) {
  return (
    order.payment_channel === channel &&
    Boolean(order.midtrans_order_id) &&
    Boolean(
      order.payment_qr_url ||
        order.payment_qr_string ||
        order.payment_va_number ||
        order.payment_bill_key ||
        order.payment_deeplink_url,
    )
  );
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return jsonResponse({ error: "Method not allowed." }, 405);
  }

  let supabaseAdmin: ReturnType<typeof createClient> | null = null;
  let acquiredOrderId = "";
  let lockToken = "";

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

    supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey);

    const { data: order, error: orderError } = await supabaseAdmin
      .from("membership_orders")
      .select(ORDER_SELECT_COLUMNS)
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

      const lockTimestampMs = order.payment_charge_in_progress_at
        ? Date.parse(String(order.payment_charge_in_progress_at))
        : NaN;
      if (
        Number.isFinite(lockTimestampMs) &&
        lockTimestampMs > Date.now() - LOCK_TTL_MS
      ) {
        return jsonResponse({
          synced: false,
          switching: true,
          paymentStatus: order.payment_status,
        });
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
        const { data: expiredRow } = await supabaseAdmin
          .from("membership_orders")
          .update({
            payment_status: "expired",
            order_status: "expired",
            updated_at: new Date().toISOString(),
          })
          .eq("id", order.id)
          .eq("payment_status", "pending")
          .eq("midtrans_order_id", order.midtrans_order_id)
          .is("payment_charge_in_progress_at", null)
          .select("id")
          .maybeSingle();

        return jsonResponse({
          synced: Boolean(expiredRow),
          paymentStatus: expiredRow ? "expired" : order.payment_status,
        });
      }

      if (txStatus === "cancel" || txStatus === "deny") {
        const { data: cancelledRow } = await supabaseAdmin
          .from("membership_orders")
          .update({
            payment_status: "cancelled",
            order_status: "cancelled",
            updated_at: new Date().toISOString(),
          })
          .eq("id", order.id)
          .eq("payment_status", "pending")
          .eq("midtrans_order_id", order.midtrans_order_id)
          .is("payment_charge_in_progress_at", null)
          .select("id")
          .maybeSingle();

        return jsonResponse({
          synced: Boolean(cancelledRow),
          paymentStatus: cancelledRow ? "cancelled" : order.payment_status,
        });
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

    if (order.payment_status === "paid" && order.order_status === "paid") {
      return jsonResponse(
        {
          error: "Pesanan ini sudah dibayar.",
          alreadyPaid: true,
        },
        409,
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

    if (hasCachedInstructionForChannel(order, channel)) {
      return jsonResponse(buildChargeResponseFromOrder(order, true));
    }

    // Kunci atomik di DB agar dua request bersamaan tidak memicu double-charge ke Midtrans.
    const candidateToken = crypto.randomUUID();
    const staleLockIso = new Date(Date.now() - LOCK_TTL_MS).toISOString();

    const { data: lockRow, error: lockError } = await supabaseAdmin
      .from("membership_orders")
      .update({
        payment_charge_in_progress_at: new Date().toISOString(),
        payment_charge_lock_token: candidateToken,
      })
      .eq("id", order.id)
      .eq("payment_status", "pending")
      .eq("order_status", "pending")
      .or(
        `payment_charge_in_progress_at.is.null,payment_charge_in_progress_at.lt.${staleLockIso}`,
      )
      .select("id")
      .maybeSingle();

    if (lockError) {
      return jsonResponse(
        {
          error: `Gagal mengunci transaksi pembayaran: ${lockError.message}`,
        },
        500,
      );
    }

    if (!lockRow) {
      // Request lain sedang memproses charge untuk order ini. Tunggu singkat lalu pakai hasilnya jika channel sama.
      for (let attempt = 0; attempt < 5; attempt += 1) {
        await new Promise((resolve) => setTimeout(resolve, 450));
        const { data: refreshedOrder } = await supabaseAdmin
          .from("membership_orders")
          .select(ORDER_SELECT_COLUMNS)
          .eq("id", order.id)
          .maybeSingle();

        if (
          refreshedOrder?.payment_status === "paid" &&
          refreshedOrder?.order_status === "paid"
        ) {
          return jsonResponse(
            {
              error: "Pesanan ini sudah dibayar.",
              alreadyPaid: true,
            },
            409,
          );
        }

        if (refreshedOrder && hasCachedInstructionForChannel(refreshedOrder, channel)) {
          return jsonResponse(buildChargeResponseFromOrder(refreshedOrder, true));
        }
      }

      return jsonResponse(
        {
          error:
            "Permintaan pembayaran sedang diproses, silakan tunggu beberapa detik.",
        },
        409,
      );
    } else {
      acquiredOrderId = order.id;
      lockToken = candidateToken;
    }

    // Baca ulang order setelah mendapat lock agar kondisi terbaru (hasil request sebelumnya) tetap dihormati.
    const { data: lockedOrder, error: reloadError } = await supabaseAdmin
      .from("membership_orders")
      .select(ORDER_SELECT_COLUMNS)
      .eq("id", order.id)
      .maybeSingle();

    if (reloadError || !lockedOrder) {
      return jsonResponse({ error: "Pesanan tidak ditemukan." }, 404);
    }

    if (
      lockedOrder.payment_status === "paid" &&
      lockedOrder.order_status === "paid"
    ) {
      return jsonResponse(
        {
          error: "Pesanan ini sudah dibayar.",
          alreadyPaid: true,
        },
        409,
      );
    }

    if (hasCachedInstructionForChannel(lockedOrder, channel)) {
      return jsonResponse(buildChargeResponseFromOrder(lockedOrder, true));
    }

    // Jika sebelumnya ada transaksi Midtrans untuk channel lain, cek/batalkan dulu sebelum charge baru.
    if (lockedOrder.midtrans_order_id) {
      const cancelPrev = await cancelMidtransTransaction(
        lockedOrder.midtrans_order_id,
      );

      if (cancelPrev.alreadyPaid) {
        const { data: statusData } = await midtransRequest(
          `/v2/${encodeURIComponent(lockedOrder.midtrans_order_id)}/status`,
          "GET",
        );

        await supabaseAdmin.rpc("finalize_membership_order_payment", {
          p_order_id: lockedOrder.id,
          p_provider: "midtrans",
          p_provider_reference: String(
            statusData?.transaction_id || lockedOrder.midtrans_order_id,
          ),
          p_amount: Number(statusData?.gross_amount || lockedOrder.total),
          p_provider_payload: statusData || {},
        });

        return jsonResponse(
          {
            error: "Pembayaran sebelumnya sudah diterima oleh Midtrans.",
            alreadyPaid: true,
          },
          409,
        );
      }

      if (!cancelPrev.ok) {
        return jsonResponse(
          {
            error:
              cancelPrev.message ||
              "Gagal membatalkan transaksi Midtrans sebelumnya. Permintaan pembayaran baru dihentikan untuk mencegah tagihan ganda.",
            expired: Boolean(cancelPrev.expired),
            midtransStatus: cancelPrev.midtransStatus || null,
          },
          cancelPrev.expired ? 409 : 502,
        );
      }
    }

    const { data: profile } = await supabaseAdmin
      .from("profiles")
      .select("full_name, email, phone")
      .eq("id", user.id)
      .maybeSingle();

    const remainingMinutes = Number.isFinite(expiresAtMs)
      ? Math.max(1, Math.ceil((expiresAtMs - Date.now()) / 60000))
      : 15;

    const compactOrderId = String(lockedOrder.id).replace(/-/g, "");
    const nextMidtransOrderId = `${compactOrderId}-${Date.now().toString(36)}`;

    const chargeBody = buildChargePayload({
      midtransOrderId: nextMidtransOrderId,
      grossAmount: Math.round(Number(lockedOrder.total)),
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

    const updatePayload: Record<string, unknown> = {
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
      payment_charge_in_progress_at: null,
      payment_charge_lock_token: null,
    };

    const { data: updatedRow, error: updateError } = await supabaseAdmin
      .from("membership_orders")
      .update(updatePayload)
      .eq("id", lockedOrder.id)
      .eq("payment_status", "pending")
      .eq("payment_charge_lock_token", lockToken)
      .select("id")
      .maybeSingle();

    if (updateError || !updatedRow) {
      const dbErrorReason =
        updateError?.message ||
        "Lock token tidak cocok atau status pesanan sudah berubah.";

      const reconcileCancel = await cancelMidtransTransaction(
        nextMidtransOrderId,
      );

      if (reconcileCancel.alreadyPaid) {
        const { data: statusData } = await midtransRequest(
          `/v2/${encodeURIComponent(nextMidtransOrderId)}/status`,
          "GET",
        );

        await supabaseAdmin.rpc("finalize_membership_order_payment", {
          p_order_id: lockedOrder.id,
          p_provider: "midtrans",
          p_provider_reference: String(
            statusData?.transaction_id || nextMidtransOrderId,
          ),
          p_amount: Number(statusData?.gross_amount || lockedOrder.total),
          p_provider_payload: statusData || {},
        });

        return jsonResponse(
          {
            error: "Pembayaran sudah diterima oleh Midtrans.",
            alreadyPaid: true,
          },
          409,
        );
      }

      if (!reconcileCancel.ok) {
        console.error("CRITICAL: Midtrans charge reconciliation failed", {
          orderId: lockedOrder.id,
          nextMidtransOrderId,
          dbErrorReason,
          reconcileMessage: reconcileCancel.message,
        });

        return jsonResponse(
          {
            error: `Gagal menyimpan instruksi pembayaran (${dbErrorReason}) dan rekonsiliasi pembatalan Midtrans gagal: ${reconcileCancel.message}`,
            midtransOrderId: nextMidtransOrderId,
          },
          500,
        );
      }

      return jsonResponse(
        {
          error: `Gagal menyimpan instruksi pembayaran (${dbErrorReason}). Transaksi Midtrans baru telah dibatalkan otomatis.`,
        },
        500,
      );
    }

    lockToken = "";

    return jsonResponse({
      orderId: lockedOrder.id,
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
  } finally {
    if (supabaseAdmin && acquiredOrderId && lockToken) {
      await supabaseAdmin
        .from("membership_orders")
        .update({
          payment_charge_in_progress_at: null,
          payment_charge_lock_token: null,
        })
        .eq("id", acquiredOrderId)
        .eq("payment_charge_lock_token", lockToken);
    }
  }
});
