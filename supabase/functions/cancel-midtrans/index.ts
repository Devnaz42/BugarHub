import { createClient } from "npm:@supabase/supabase-js@2";
import {
  cancelMidtransTransaction,
  corsHeaders,
  jsonResponse,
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
    const orderId = String(payload?.orderId || "").trim();

    if (!orderId) {
      return jsonResponse({ error: "orderId wajib diisi." }, 400);
    }

    const supabaseAdmin = createClient(supabaseUrl, supabaseServiceRoleKey);

    const { data: order, error: orderError } = await supabaseAdmin
      .from("membership_orders")
      .select("id, midtrans_order_id, payment_status, order_status")
      .eq("id", orderId)
      .eq("member_id", user.id)
      .maybeSingle();

    if (orderError || !order) {
      return jsonResponse(
        { error: "Pesanan tidak ditemukan atau bukan milik akun ini." },
        404,
      );
    }

    if (order.midtrans_order_id && order.payment_status === "pending") {
      const cancelResult = await cancelMidtransTransaction(
        order.midtrans_order_id,
      );

      if (!cancelResult.ok) {
        return jsonResponse(
          {
            error: cancelResult.message,
            alreadyPaid: Boolean(cancelResult.alreadyPaid),
            expired: Boolean(cancelResult.expired),
            midtransStatus: cancelResult.midtransStatus || null,
          },
          cancelResult.alreadyPaid ? 409 : 502,
        );
      }
    }

    const { data: cancelStatus, error: cancelError } = await supabaseUser.rpc(
      "cancel_membership_order",
      { p_order_id: orderId },
    );

    if (cancelError) {
      return jsonResponse({ error: cancelError.message }, 400);
    }

    return jsonResponse({ status: cancelStatus });
  } catch (error) {
    console.error("cancel-midtrans error:", error);
    return jsonResponse(
      {
        error:
          error instanceof Error
            ? error.message
            : "Gagal membatalkan pesanan.",
      },
      500,
    );
  }
});
