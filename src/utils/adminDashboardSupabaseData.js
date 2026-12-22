import { supabase } from "../lib/supabaseClient";

const PAGE_SIZE = 500;
const DAY_MS = 24 * 60 * 60 * 1000;

async function fetchAllPages(buildQuery) {
  const rows = [];
  for (let offset = 0; ; offset += PAGE_SIZE) {
    const { data, error } = await buildQuery().range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;
    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) return rows;
  }
}

function isoDate(date) {
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;
}

export async function fetchAdminDashboardData() {
  const now = new Date();
  const today = isoDate(now);
  const weekEndDate = new Date(now);
  weekEndDate.setDate(weekEndDate.getDate() + 7);
  const thirtyDaysAgo = new Date(now.getTime() - 29 * DAY_MS);
  const [members, trainers, trainerDetails, memberships, classes, ptSchedule, orders] = await Promise.all([
    fetchAllPages(() => supabase.from("profiles").select("id, full_name, status, created_at").eq("role", "member").order("created_at", { ascending: false })),
    fetchAllPages(() => supabase.from("profiles").select("id, status").eq("role", "trainer")),
    fetchAllPages(() => supabase.from("trainer_profiles").select("user_id, status")),
    fetchAllPages(() => supabase.from("membership_accounts").select("member_id, status, started_at, expires_at, created_at").order("created_at", { ascending: false })),
    fetchAllPages(() => supabase.from("classes").select("id, enrolled_count, class_date, status").gte("class_date", today).lt("class_date", isoDate(weekEndDate)).eq("status", "published")),
    supabase.rpc("get_admin_pt_schedule"),
    fetchAllPages(() => supabase.from("membership_orders").select("id, member_id, total, payment_status, created_at").eq("payment_status", "paid").gte("created_at", thirtyDaysAgo.toISOString()).order("created_at", { ascending: false })),
  ]);
  if (ptSchedule.error) throw new Error(`Gagal mengambil jadwal PT: ${ptSchedule.error.message}`);

  const latestMembershipByMember = new Map();
  for (const membership of memberships) {
    const previous = latestMembershipByMember.get(membership.member_id);
    if (!previous || new Date(membership.created_at || 0) > new Date(previous.created_at || 0)) {
      latestMembershipByMember.set(membership.member_id, membership);
    }
  }
  const activeMemberIds = new Set();
  let expiredMemberships = 0;
  for (const member of members) {
    const membership = latestMembershipByMember.get(member.id);
    const expiry = Date.parse(membership?.expires_at || "");
    const start = Date.parse(membership?.started_at || "");
    if (membership?.status === "active" && (!Number.isFinite(start) || start <= now.getTime()) && (!Number.isFinite(expiry) || expiry > now.getTime())) activeMemberIds.add(member.id);
    else if (membership?.status === "expired" || (Number.isFinite(expiry) && expiry <= now.getTime())) expiredMemberships += 1;
  }

  const activeTrainerIds = new Set(trainerDetails.filter((trainer) => trainer.status === "active").map((trainer) => trainer.user_id));
  const activeTrainers = trainers.filter((trainer) => trainer.status === "active" && activeTrainerIds.has(trainer.id)).length;
  const ptRowsThisWeek = (ptSchedule.data || []).filter((booking) => booking.booking_date >= today && booking.booking_date < isoDate(weekEndDate) && !["cancelled", "rejected", "declined"].includes(booking.booking_status));
  const attendeesThisWeek = classes.reduce((sum, item) => sum + Number(item.enrolled_count || 0), 0) + ptRowsThisWeek.length;
  const revenueThisMonth = orders.reduce((sum, order) => sum + Number(order.total || 0), 0);

  const chartStart = new Date(now.getTime() - 29 * DAY_MS);
  const dailyRevenue = Array.from({ length: 30 }, (_, index) => {
    const date = new Date(chartStart);
    date.setDate(chartStart.getDate() + index);
    return { date, total: 0 };
  });
  const dailyRevenueMap = new Map(dailyRevenue.map((item) => [isoDate(item.date), item]));
  for (const order of orders) {
    const bucket = dailyRevenueMap.get(isoDate(new Date(order.created_at)));
    if (bucket) bucket.total += Number(order.total || 0);
  }

  const memberNames = new Map(members.map((member) => [member.id, member.full_name || "Member BugarHub"]));
  const activities = [
    ...members.slice(0, 12).map((member) => ({
      title: "Member terdaftar", detail: member.full_name || "Member BugarHub", at: member.created_at, icon: "users",
    })),
    ...orders.slice(0, 12).map((order) => ({
      title: "Pembayaran diterima", detail: `${memberNames.get(order.member_id) || "Member"} • Rp ${Number(order.total || 0).toLocaleString("id-ID")}`, at: order.created_at, icon: "wallet",
    })),
  ].filter((item) => item.at).sort((a, b) => new Date(b.at) - new Date(a.at)).slice(0, 6);

  return {
    totalMembers: members.length,
    activeMembers: activeMemberIds.size,
    expiredMemberships,
    activeTrainers,
    classesThisWeek: classes.length + ptRowsThisWeek.length,
    attendeesThisWeek,
    revenueThisMonth,
    dailyRevenue,
    activities,
    updatedAt: now.toISOString(),
  };
}
