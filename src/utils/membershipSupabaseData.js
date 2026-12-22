import { apiRequest, getAccessToken } from "../lib/apiClient";

export async function fetchMembershipCatalog() {
  const data = await apiRequest("/membership/catalog", { auth: false });
  return {
    membershipPlans: data?.membershipPlans || [],
    ptTokenPacks: data?.ptTokenPacks || [],
  };
}

export async function fetchMemberMembershipData() {
  const data = await apiRequest("/member/membership");
  return {
    memberId: data.memberId,
    membershipStatus: data.membershipStatus,
    ptCredits: Math.max(0, Number(data.ptCredits) || 0),
    activeMembership: data.activeMembership || null,
    membershipAccounts: data.membershipAccounts || [],
  };
}

export function getMembershipPurchaseSummaryFromCatalog(draft, catalog) {
  const plan =
    catalog.membershipPlans.find(
      (item) => item.id === draft?.planId || item.databaseId === draft?.planId
    ) || null;

  const tokenPack =
    catalog.ptTokenPacks.find(
      (item) =>
        item.id === draft?.tokenPackId || item.databaseId === draft?.tokenPackId
    ) || null;

  const membershipSubtotal = plan?.price || 0;
  const tokenSubtotal = tokenPack?.price || 0;

  const promoDiscount = Math.min(
    membershipSubtotal,
    Math.max(0, Number(draft?.promoDiscount) || 0)
  );

  const total = Math.max(0, membershipSubtotal + tokenSubtotal - promoDiscount);
  const tokenCount = (plan?.bonusTokens || 0) + (tokenPack?.tokens || 0);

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

export async function createMembershipOrder({ draft, catalog, paymentMethod }) {
  if (!draft || !catalog) {
    throw new Error("Data checkout tidak lengkap.");
  }

  const plan = draft.planId
    ? catalog.membershipPlans.find((item) => item.id === draft.planId)
    : null;

  const tokenPack = draft.tokenPackId
    ? catalog.ptTokenPacks.find((item) => item.id === draft.tokenPackId)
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
  const normalizedPaymentMethod = paymentMethods[paymentMethod];
  if (!normalizedPaymentMethod) {
    throw new Error("Metode pembayaran tidak valid.");
  }

  const data = await apiRequest("/member/membership/orders", {
    method: "POST",
    body: {
      item_type: itemType,
      membership_plan_id: plan?.databaseId || null,
      token_package_id: tokenPack?.databaseId || null,
      quantity: 1,
      payment_method: normalizedPaymentMethod,
    },
  });

  const orderId = data?.order?.orderId;
  if (!orderId) {
    throw new Error("Gagal membuat pesanan. Silakan coba kembali.");
  }

  window.dispatchEvent(new Event("bugarhub-membership-updated"));

  return {
    orderId,
    itemType,
    plan,
    tokenPack,
  };
}

export async function fetchPendingMembershipOrder() {
  if (!getAccessToken()) return null;
  try {
    const data = await apiRequest("/member/membership/orders/pending");
    return data?.pending_order || null;
  } catch {
    return null;
  }
}

export async function fetchMembershipOrder(orderId) {
  if (!orderId) {
    throw new Error("ID pesanan tidak ditemukan.");
  }

  const data = await apiRequest(`/member/membership/orders/${encodeURIComponent(orderId)}`);
  const order = data?.order;
  if (!order) {
    throw new Error("Pesanan tidak ditemukan atau kamu tidak memiliki akses.");
  }

  return {
    id: order.id,
    total: Number(order.total),
    paymentMethod: order.paymentMethod,
    paymentStatus: order.paymentStatus,
    orderStatus: order.orderStatus,
    expiresAt: order.expiresAt,
    createdAt: order.createdAt,
    midtransOrderId: order.midtransOrderId || null,
    transactionId: order.midtransTransactionId || null,
    paymentChannel: order.paymentChannel || null,
    qrUrl: order.qrUrl || null,
    qrString: order.qrString || null,
    vaNumber: order.vaNumber || null,
    billerCode: order.billerCode || null,
    billKey: order.billKey || null,
    deeplinkUrl: order.deeplinkUrl || null,
  };
}

const inFlightChargeRequests = new Map();

export async function chargeMidtransOrder({ orderId, channel, callbackUrl }) {
  if (!orderId || !channel) {
    throw new Error("Order ID dan metode pembayaran wajib dipilih.");
  }

  const dedupeKey = `${orderId}:${String(channel).toLowerCase()}`;
  const existingRequest = inFlightChargeRequests.get(dedupeKey);
  if (existingRequest) {
    return existingRequest;
  }

  const requestPromise = (async () => {
    try {
      return await apiRequest("/member/payments/midtrans/charge", {
        method: "POST",
        body: {
          orderId,
          channel,
          ...(callbackUrl ? { callbackUrl } : {}),
        },
      });
    } catch (error) {
      const err = new Error(error.message || "Gagal menghubungkan ke server pembayaran Midtrans.");
      err.alreadyPaid = Boolean(error.payload?.alreadyPaid);
      throw err;
    }
  })().finally(() => {
    inFlightChargeRequests.delete(dedupeKey);
  });

  inFlightChargeRequests.set(dedupeKey, requestPromise);
  return requestPromise;
}

export async function cancelMembershipOrder(orderId) {
  if (!orderId) {
    throw new Error("ID pesanan tidak ditemukan.");
  }

  try {
    const data = await apiRequest("/member/payments/midtrans/cancel", {
      method: "POST",
      body: { orderId },
    });

    if (!["cancelled", "expired"].includes(data?.status)) {
      throw new Error("Pembatalan belum dikonfirmasi oleh Midtrans.");
    }

    window.dispatchEvent(new Event("bugarhub-membership-updated"));
    return data.status;
  } catch (error) {
    const err = new Error(error.message || "Gagal membatalkan transaksi di Midtrans.");
    err.alreadyPaid = Boolean(error.payload?.alreadyPaid);
    throw err;
  }
}

export async function syncMidtransOrderStatus(orderId) {
  if (!orderId) return null;

  try {
    return await apiRequest("/member/payments/midtrans/sync", {
      method: "POST",
      body: { orderId },
    });
  } catch {
    return null;
  }
}
