import { supabase } from "../lib/supabaseClient";

const PAGE_SIZE = 500;
const ID_BATCH_SIZE = 100;

async function fetchAllPages(buildQuery) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await buildQuery().range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

function splitIntoBatches(values, size) {
  const batches = [];
  for (let index = 0; index < values.length; index += size) batches.push(values.slice(index, index + size));
  return batches;
}

function monthStartOffset(date, amount) {
  return new Date(date.getFullYear(), date.getMonth() + amount, 1);
}

function monthKey(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}`;
}

export async function fetchAdminSalesReport() {
  const now = new Date();
  const firstMonth = monthStartOffset(now, -5);
  const orders = await fetchAllPages(() => supabase
    .from("membership_orders")
    .select("id, total, subtotal, discount, payment_status, created_at")
    .eq("payment_status", "paid")
    .gte("created_at", firstMonth.toISOString())
    .order("created_at", { ascending: true }));

  const orderIds = orders.map((order) => order.id);
  const itemBatches = await Promise.all(splitIntoBatches(orderIds, ID_BATCH_SIZE).map((ids) => fetchAllPages(() => supabase
    .from("membership_order_items")
    .select("order_id, item_type, item_name, quantity, unit_price, line_total")
    .in("order_id", ids))));
  const items = itemBatches.flat();
  const itemsByOrder = new Map();
  for (const item of items) {
    const list = itemsByOrder.get(item.order_id) || [];
    list.push(item);
    itemsByOrder.set(item.order_id, list);
  }

  const months = Array.from({ length: 6 }, (_, index) => {
    const date = monthStartOffset(now, index - 5);
    return { key: monthKey(date), month: date.toLocaleDateString("id-ID", { month: "short", year: "numeric" }), membership: 0, ptTokens: 0, total: 0, transactions: 0 };
  });
  const monthByKey = new Map(months.map((month) => [month.key, month]));
  const salesByItem = new Map();
  let membershipRevenue = 0;
  let ptTokenRevenue = 0;
  let totalRevenue = 0;
  let totalTransactions = 0;
  let currentMonthRevenue = 0;
  let previousMonthRevenue = 0;
  const currentKey = monthKey(now);
  const previousKey = monthKey(monthStartOffset(now, -1));

  for (const order of orders) {
    const date = new Date(order.created_at);
    const month = monthByKey.get(monthKey(date));
    const orderItems = itemsByOrder.get(order.id) || [];
    const rawItemsTotal = orderItems.reduce((sum, item) => sum + Number(item.line_total || 0), 0);
    const paidTotal = Number(order.total || 0);
    if (!month || orderItems.length === 0 || rawItemsTotal <= 0) continue;
    month.transactions += 1;
    totalTransactions += 1;

    for (const item of orderItems) {
      const itemRawTotal = Number(item.line_total || 0);
      const actualRevenue = paidTotal * (itemRawTotal / rawItemsTotal);
      const category = item.item_type === "membership" ? "membership" : item.item_type === "pt_tokens" ? "ptTokens" : "other";
      month[category] = (month[category] || 0) + actualRevenue;
      month.total += actualRevenue;
      totalRevenue += actualRevenue;
      if (category === "membership") membershipRevenue += actualRevenue;
      if (category === "ptTokens") ptTokenRevenue += actualRevenue;

      const itemName = item.item_name || (category === "ptTokens" ? "Paket Token PT" : category === "membership" ? "Membership" : "Produk lainnya");
      const row = salesByItem.get(itemName) || { item: itemName, type: category, transactions: new Set(), quantity: 0, unitValueTotal: 0, revenue: 0 };
      row.transactions.add(order.id);
      row.quantity += Number(item.quantity || 0);
      row.unitValueTotal += Number(item.unit_price || 0) * Number(item.quantity || 0);
      row.revenue += actualRevenue;
      salesByItem.set(itemName, row);
    }
    if (month.key === currentKey) currentMonthRevenue += paidTotal;
    if (month.key === previousKey) previousMonthRevenue += paidTotal;
  }

  const salesRows = [...salesByItem.values()]
    .map((row) => ({
      item: row.item,
      type: row.type,
      transactions: row.transactions.size,
      averagePrice: row.quantity ? row.unitValueTotal / row.quantity : 0,
      revenue: row.revenue,
      contribution: totalRevenue ? (row.revenue / totalRevenue) * 100 : 0,
    }))
    .sort((a, b) => b.revenue - a.revenue);
  const growthPercent = previousMonthRevenue > 0 ? ((currentMonthRevenue - previousMonthRevenue) / previousMonthRevenue) * 100 : null;

  return {
    months,
    salesRows,
    membershipRevenue,
    ptTokenRevenue,
    totalRevenue,
    totalTransactions,
    currentMonthRevenue,
    previousMonthRevenue,
    growthPercent,
    periodLabel: `${months[0].month} – ${months[5].month}`,
    updatedAt: now.toISOString(),
  };
}
