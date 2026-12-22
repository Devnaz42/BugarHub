
import { supabase } from "../lib/supabaseClient";

// Tampilan tambahan untuk paket Membership.
// Harga, durasi, bonus, dan fasilitas tetap berasal dari Supabase.
function getPlanPresentation(name) {
  const normalizedName = String(name || "").toLowerCase();

  if (normalizedName.includes("bronze")) {
    return { icon: "dumbbell", featured: false };
  }

  if (normalizedName.includes("silver")) {
    return { icon: "bolt", featured: true };
  }

  if (normalizedName.includes("gold")) {
    return { icon: "crown", featured: false };
  }

  return { icon: "dumbbell", featured: false };
}

// Mengubah format database menjadi format yang digunakan UI.
function getLegacyMembershipId(name) {
  const normalized = String(name || "").toLowerCase();

  if (normalized.includes("bronze")) return "bronze";
  if (normalized.includes("silver")) return "silver";
  if (normalized.includes("gold")) return "gold";

  return `membership-${normalized.replace(/\s+/g, "-")}`;
}

function mapMembershipPlan(row) {
  const presentation = getPlanPresentation(row.name);

  return {
    id: getLegacyMembershipId(row.name),
    databaseId: row.id,
    name: row.name,
    price: Number(row.price),
    durationDays: Number(row.duration_days),
    bonusTokens: Number(row.bonus_tokens ?? 0),
    description: row.description || "Paket Membership BugarHub.",
    features: Array.isArray(row.benefits) ? row.benefits : [],
    icon: presentation.icon,
    featured: presentation.featured,
  };
}

// Mengubah format paket token dari database.
function mapPTTokenPackage(row) {
  const tokens = Number(row.token_amount);

  return {
    id: `token-${tokens}`,
    databaseId: row.id,
    name: row.name,
    tokens,
    price: Number(row.price),
    description:
      tokens === 1
        ? "Untuk satu sesi PT"
        : "Paket token untuk sesi latihan PT",
    featured: tokens === 5,
  };
}

// Mengambil katalog Membership dan PT Token dari Supabase.
export async function fetchMembershipCatalog() {
  const [plansResult, tokensResult] = await Promise.all([
    supabase
      .from("membership_plans")
      .select(
        "id, name, description, duration_days, price, benefits, bonus_tokens"
      )
      .eq("is_active", true)
      .order("price", { ascending: true }),

    supabase
      .from("pt_token_packages")
      .select("id, name, token_amount, price")
      .eq("is_active", true)
      .order("token_amount", { ascending: true }),
  ]);

  if (plansResult.error) {
    throw new Error(
      `Gagal mengambil paket Membership: ${plansResult.error.message}`
    );
  }

  if (tokensResult.error) {
    throw new Error(
      `Gagal mengambil paket PT Token: ${tokensResult.error.message}`
    );
  }

  return {
    membershipPlans: (plansResult.data || []).map(mapMembershipPlan),
    ptTokenPacks: (tokensResult.data || []).map(mapPTTokenPackage),
  };
}

// Mengambil data Membership dan PT Credits milik Member yang login.
export async function fetchMemberMembershipData() {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError) {
    throw new Error(`Gagal memeriksa akun: ${authError.message}`);
  }

  if (!user) {
    throw new Error("Sesi login tidak ditemukan. Silakan login kembali.");
  }

  // Pastikan akun adalah Member yang aktif.
  const { data: profile, error: profileError } = await supabase
    .from("profiles")
    .select("id, role, status")
    .eq("id", user.id)
    .maybeSingle();

  if (profileError) {
    throw new Error(
      `Gagal mengambil profil Member: ${profileError.message}`
    );
  }

  if (!profile || profile.role !== "member" || profile.status !== "active") {
    throw new Error("Akun tidak memiliki akses sebagai Member aktif.");
  }

  // Ambil saldo PT dan seluruh riwayat Membership.
  const [entitlementResult, membershipResult] = await Promise.all([
    supabase
      .from("member_entitlements")
      .select("member_id, pt_credits, updated_at")
      .eq("member_id", user.id)
      .maybeSingle(),

    supabase
      .from("membership_accounts")
      .select(
        "id, plan_id, plan_name, status, started_at, expires_at, source_order_id, created_at"
      )
      .eq("member_id", user.id)
      .order("expires_at", { ascending: false })
      .order("created_at", { ascending: false }),
  ]);

  if (entitlementResult.error) {
    throw new Error(
      `Gagal mengambil PT Credits: ${entitlementResult.error.message}`
    );
  }

  if (membershipResult.error) {
    throw new Error(
      `Gagal mengambil Membership: ${membershipResult.error.message}`
    );
  }

  const now = Date.now();
  const membershipAccounts = membershipResult.data || [];

  // Cari Membership yang benar-benar sudah dimulai
  // dan belum melewati tanggal kedaluwarsa.
  const activeRecord = membershipAccounts.find((record) => {
    if (record.status !== "active") return false;

    const startedAt = Date.parse(record.started_at || "");
    const expiresAt = Date.parse(record.expires_at || "");

    return (
      Number.isFinite(startedAt) &&
      startedAt <= now &&
      Number.isFinite(expiresAt) &&
      expiresAt > now
    );
  });

  return {
    memberId: user.id,

    membershipStatus: activeRecord ? "active" : "inactive",

    ptCredits: Math.max(
      0,
      Number(entitlementResult.data?.pt_credits) || 0
    ),

    activeMembership: activeRecord
      ? {
          id: activeRecord.id,
          planId: activeRecord.plan_id,
          planName: activeRecord.plan_name,
          status: activeRecord.status,
          startedAt: activeRecord.started_at,
          expiresAt: activeRecord.expires_at,
          sourceOrderId: activeRecord.source_order_id,
        }
      : null,

    membershipAccounts,
  };
}

export function getMembershipPurchaseSummaryFromCatalog(draft, catalog) {
  const plan = catalog.membershipPlans.find(
    (item) =>
      item.id === draft?.planId ||
      item.databaseId === draft?.planId
  ) || null;

  const tokenPack = catalog.ptTokenPacks.find(
    (item) =>
      item.id === draft?.tokenPackId ||
      item.databaseId === draft?.tokenPackId
  ) || null;

  const membershipSubtotal = plan?.price || 0;
  const tokenSubtotal = tokenPack?.price || 0;

  const promoDiscount = Math.min(
    membershipSubtotal,
    Math.max(0, Number(draft?.promoDiscount) || 0)
  );

  const total = Math.max(
    0,
    membershipSubtotal + tokenSubtotal - promoDiscount
  );

  const tokenCount =
    (plan?.bonusTokens || 0) + (tokenPack?.tokens || 0);

  const itemLabels = [];

  if (plan) itemLabels.push(plan.name);

  if (plan?.bonusTokens > 0) {
    itemLabels.push(`Bonus ${plan.bonusTokens} Token PT`);
  }

  if (tokenPack) {
    itemLabels.push(`${tokenPack.tokens} Token PT`);
  }

  return {
    plan,
    tokenPack,
    membershipSubtotal,
    tokenSubtotal,
    promoDiscount,
    total,
    tokenCount,
    itemLabel: itemLabels.join(" + ") || "Belum ada pilihan",
    purchaseType: plan ? "membership" : tokenPack ? "tokens" : null,
  };
}


export async function createMembershipOrder({
  draft,
  catalog,
  paymentMethod,
}) {
  if (!draft || !catalog) {
    throw new Error("Data checkout tidak lengkap.");
  }

  const plan = draft.planId
    ? catalog.membershipPlans.find(
        (item) => item.id === draft.planId
      )
    : null;

  const tokenPack = draft.tokenPackId
    ? catalog.ptTokenPacks.find(
        (item) => item.id === draft.tokenPackId
      )
    : null;

  if (draft.planId && !plan) {
    throw new Error("Paket Membership tidak ditemukan.");
  }

  if (draft.tokenPackId && !tokenPack) {
    throw new Error("Paket PT Token tidak ditemukan.");
  }

  if (!plan && !tokenPack) {
    throw new Error("Pilih paket terlebih dahulu.");
  }

  // Promo belum didukung oleh validasi backend.
  if (Number(draft.promoDiscount) > 0 || draft.promoApplied) {
    throw new Error(
      "Kode promo sementara belum tersedia. Silakan lanjut tanpa promo."
    );
  }

  const itemType =
    plan && tokenPack
      ? "membership_and_tokens"
      : plan
        ? "membership"
        : "pt_tokens";

  const paymentMethods = {
    QRIS: "qris",
    VA: "virtual_account",
  };

  const normalizedPaymentMethod =
    paymentMethods[paymentMethod];

  if (!normalizedPaymentMethod) {
    throw new Error("Metode pembayaran tidak valid.");
  }

  const { data, error } = await supabase.rpc(
    "create_membership_order",
    {
      p_item_type: itemType,
      p_membership_plan_id: plan?.databaseId || null,
      p_token_package_id: tokenPack?.databaseId || null,
      p_quantity: 1,
      p_payment_method: normalizedPaymentMethod,
    }
  );

  if (error) {
    throw new Error(
      `Gagal membuat pesanan: ${error.message}`
    );
  }

  if (!data) {
    throw new Error("Gagal membuat pesanan. Silakan coba kembali.");
  }

  window.dispatchEvent(new Event("bugarhub-membership-updated"));

  return {
    orderId: data,
    itemType,
    plan,
    tokenPack,
  };
}

/**
 * Mengambil pesanan Membership / Token PT terbaru yang masih menunggu pembayaran.
 */
export async function fetchPendingMembershipOrder() {
  const {
    data: { user },
    error: authError,
  } = await supabase.auth.getUser();

  if (authError || !user) {
    return null;
  }

  const { data: order, error: orderError } = await supabase
    .from("membership_orders")
    .select(
      "id, total, payment_method, payment_status, order_status, expires_at, created_at"
    )
    .eq("member_id", user.id)
    .eq("payment_status", "pending")
    .eq("order_status", "pending")
    .order("created_at", { ascending: false })
    .limit(1)
    .maybeSingle();

  if (orderError || !order) {
    return null;
  }

  const expiresAtMs = Date.parse(order.expires_at || "");
  if (Number.isFinite(expiresAtMs) && expiresAtMs <= Date.now()) {
    return null;
  }

  let items = [];
  try {
    const { data: itemRows, error: itemsError } = await supabase
      .from("membership_order_items")
      .select(
        "item_type, item_name, membership_plan_id, token_package_id, quantity, tokens_per_unit, bonus_tokens, line_total"
      )
      .eq("order_id", order.id);

    if (!itemsError && Array.isArray(itemRows)) {
      items = itemRows;
    }
  } catch {
    items = [];
  }

  const membershipItem = items.find((item) => item.item_type === "membership");
  const tokenItem = items.find((item) => item.item_type === "pt_tokens");

  const itemLabels = [];
  if (membershipItem?.item_name) {
    itemLabels.push(membershipItem.item_name);
    if (Number(membershipItem.bonus_tokens) > 0) {
      itemLabels.push(`Bonus ${membershipItem.bonus_tokens} Token PT`);
    }
  }
  if (tokenItem) {
    const totalTokens =
      (Number(tokenItem.tokens_per_unit) || 0) *
      (Number(tokenItem.quantity) || 1);
    itemLabels.push(
      totalTokens > 0
        ? `${totalTokens} Token PT`
        : tokenItem.item_name || "Token PT"
    );
  }

  const paymentMethod = order.payment_method === "qris" ? "QRIS" : "VA";

  return {
    id: order.id,
    total: Number(order.total),
    paymentMethod,
    rawPaymentMethod: order.payment_method,
    paymentRoute:
      paymentMethod === "QRIS"
        ? "/membership/payment/qris"
        : "/membership/payment/va",
    paymentStatus: order.payment_status,
    orderStatus: order.order_status,
    expiresAt: order.expires_at,
    createdAt: order.created_at,
    planId: membershipItem
      ? getLegacyMembershipId(membershipItem.item_name)
      : null,
    tokenPackId:
      tokenItem && Number(tokenItem.tokens_per_unit) > 0
        ? `token-${Number(tokenItem.tokens_per_unit)}`
        : null,
    itemLabel:
      itemLabels.join(" + ") || "Pembelian Membership / Token PT",
  };
}


const ORDER_BASE_COLUMNS =
  "id, total, payment_method, payment_status, order_status, expires_at, created_at";

const ORDER_MIDTRANS_COLUMNS = `${ORDER_BASE_COLUMNS}, midtrans_order_id, midtrans_transaction_id, payment_channel, payment_qr_url, payment_qr_string, payment_va_number, payment_biller_code, payment_bill_key, payment_deeplink_url`;

function mapOrderPaymentDetails(data) {
  return {
    id: data.id,
    total: Number(data.total),
    paymentMethod: data.payment_method,
    paymentStatus: data.payment_status,
    orderStatus: data.order_status,
    expiresAt: data.expires_at,
    createdAt: data.created_at,
    midtransOrderId: data.midtrans_order_id || null,
    transactionId: data.midtrans_transaction_id || null,
    paymentChannel: data.payment_channel || null,
    qrUrl: data.payment_qr_url || null,
    qrString: data.payment_qr_string || null,
    vaNumber: data.payment_va_number || null,
    billerCode: data.payment_biller_code || null,
    billKey: data.payment_bill_key || null,
    deeplinkUrl: data.payment_deeplink_url || null,
  };
}

async function parseEdgeFunctionError(error, fallbackMessage) {
  if (error?.context && typeof error.context.json === "function") {
    try {
      const errorBody = await error.context.json();
      if (errorBody?.error) {
        return {
          message: errorBody.error,
          alreadyPaid: Boolean(errorBody.alreadyPaid),
        };
      }
    } catch {
      // Abaikan jika body bukan JSON.
    }
  }

  return {
    message: error?.message || fallbackMessage,
    alreadyPaid: false,
  };
}

/**
 * Mengambil status pesanan Member dari Supabase.
 */
export async function fetchMembershipOrder(orderId) {
  if (!orderId) {
    throw new Error("ID pesanan tidak ditemukan.");
  }

  let { data, error } = await supabase
    .from("membership_orders")
    .select(ORDER_MIDTRANS_COLUMNS)
    .eq("id", orderId)
    .maybeSingle();

  if (error && /column/i.test(error.message || "")) {
    const fallbackResult = await supabase
      .from("membership_orders")
      .select(ORDER_BASE_COLUMNS)
      .eq("id", orderId)
      .maybeSingle();
    data = fallbackResult.data;
    error = fallbackResult.error;
  }

  if (error) {
    throw new Error(
      `Gagal memeriksa status pesanan: ${error.message}`
    );
  }

  if (!data) {
    throw new Error(
      "Pesanan tidak ditemukan atau kamu tidak memiliki akses."
    );
  }

  return mapOrderPaymentDetails(data);
}

const inFlightChargeRequests = new Map();

/**
 * Membuat / mengambil instruksi pembayaran Midtrans Core API lewat Edge Function.
 * Permintaan bersamaan untuk orderId + channel yang sama dideduplikasi untuk mencegah double-charge.
 */
export async function chargeMidtransOrder({
  orderId,
  channel,
  callbackUrl,
}) {
  if (!orderId || !channel) {
    throw new Error("Order ID dan metode pembayaran wajib dipilih.");
  }

  const dedupeKey = `${orderId}:${String(channel).toLowerCase()}`;
  const existingRequest = inFlightChargeRequests.get(dedupeKey);
  if (existingRequest) {
    return existingRequest;
  }

  const requestPromise = (async () => {
    const { data, error } = await supabase.functions.invoke(
      "charge-midtrans",
      {
        body: {
          orderId,
          channel,
          ...(callbackUrl ? { callbackUrl } : {}),
        },
      }
    );

    if (error) {
      const parsed = await parseEdgeFunctionError(
        error,
        "Gagal menghubungkan ke server pembayaran Midtrans."
      );
      const err = new Error(parsed.message);
      err.alreadyPaid = parsed.alreadyPaid;
      throw err;
    }

    if (data?.error) {
      const err = new Error(data.error);
      err.alreadyPaid = Boolean(data.alreadyPaid);
      throw err;
    }

    return data;
  })().finally(() => {
    inFlightChargeRequests.delete(dedupeKey);
  });

  inFlightChargeRequests.set(dedupeKey, requestPromise);
  return requestPromise;
}

/**
 * Membatalkan pesanan melalui Edge Function cancel-midtrans.
 * Status database hanya berubah ke cancelled setelah Midtrans mengonfirmasi pembatalan.
 */
export async function cancelMembershipOrder(orderId) {
  if (!orderId) {
    throw new Error("ID pesanan tidak ditemukan.");
  }

  const { data, error } = await supabase.functions.invoke(
    "cancel-midtrans",
    {
      body: { orderId },
    }
  );

  if (error) {
    const parsed = await parseEdgeFunctionError(
      error,
      "Gagal membatalkan transaksi di Midtrans."
    );
    const err = new Error(parsed.message);
    err.alreadyPaid = parsed.alreadyPaid;
    throw err;
  }

  if (data?.error) {
    throw new Error(data.error);
  }

  if (!["cancelled", "expired"].includes(data?.status)) {
    throw new Error(
      "Pembatalan belum dikonfirmasi oleh Midtrans."
    );
  }

  window.dispatchEvent(new Event("bugarhub-membership-updated"));

  return data.status;
}

/**
 * Menyelaraskan status pembayaran terbaru langsung dari Midtrans Core API.
 */
export async function syncMidtransOrderStatus(orderId) {
  if (!orderId) return null;

  const { data, error } = await supabase.functions.invoke(
    "charge-midtrans",
    {
      body: {
        action: "sync",
        orderId,
      },
    }
  );

  if (error) {
    return null;
  }

  return data || null;
}
