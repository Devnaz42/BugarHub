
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
    throw new Error("Supabase tidak mengembalikan ID pesanan.");
  }

  return {
    orderId: data,
    itemType,
    plan,
    tokenPack,
  };
}


/**
 * Mengambil status pesanan Member dari Supabase.
 */
export async function fetchMembershipOrder(orderId) {
  if (!orderId) {
    throw new Error("ID pesanan tidak ditemukan.");
  }

  const { data, error } = await supabase
    .from("membership_orders")
    .select(
      "id, total, payment_method, payment_status, order_status, expires_at, created_at"
    )
    .eq("id", orderId)
    .maybeSingle();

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

  return {
    id: data.id,
    total: Number(data.total),
    paymentMethod: data.payment_method,
    paymentStatus: data.payment_status,
    orderStatus: data.order_status,
    expiresAt: data.expires_at,
    createdAt: data.created_at,
  };
}

/**
 * Membatalkan pesanan melalui RPC Supabase.
 */
export async function cancelMembershipOrder(orderId) {
  if (!orderId) {
    throw new Error("ID pesanan tidak ditemukan.");
  }

  const { data, error } = await supabase.rpc(
    "cancel_membership_order",
    {
      p_order_id: orderId,
    }
  );

  if (error) {
    throw new Error(
      `Gagal membatalkan pesanan: ${error.message}`
    );
  }

  if (!["cancelled", "expired"].includes(data)) {
    throw new Error(
      "Supabase mengembalikan status pembatalan yang tidak dikenal."
    );
  }

  return data;
}
