import { supabase } from "../lib/supabaseClient";

const PAGE_SIZE = 500;
const MEMBER_ID_BATCH_SIZE = 200;

async function fetchAllPages(buildQuery) {
  const rows = [];
  let offset = 0;

  while (true) {
    const { data, error } = await buildQuery().range(offset, offset + PAGE_SIZE - 1);
    if (error) throw error;

    rows.push(...(data || []));
    if (!data || data.length < PAGE_SIZE) break;
    offset += PAGE_SIZE;
  }

  return rows;
}

function splitIntoBatches(values, size) {
  const batches = [];
  for (let index = 0; index < values.length; index += size) {
    batches.push(values.slice(index, index + size));
  }
  return batches;
}

function mapMembershipStatus(record, now) {
  if (!record) return "Belum Berlangganan";

  const startsAt = Date.parse(record.started_at || "");
  const expiresAt = Date.parse(record.expires_at || "");

  if (
    record.status === "active"
    && Number.isFinite(startsAt)
    && startsAt <= now
    && Number.isFinite(expiresAt)
    && expiresAt > now
  ) return "Aktif";

  if (record.status === "expired" || (Number.isFinite(expiresAt) && expiresAt <= now)) {
    return "Berakhir";
  }

  if (Number.isFinite(startsAt) && startsAt > now) return "Akan Datang";
  if (record.status === "inactive") return "Nonaktif";
  return "Belum Berlangganan";
}

export async function fetchAdminMembers() {
  let profiles;
  try {
    profiles = await fetchAllPages(() => supabase
      .from("profiles")
      .select("id, full_name, email, phone, status, created_at")
      .eq("role", "member")
      .order("full_name", { ascending: true }));
  } catch (error) {
    throw new Error(`Gagal mengambil akun Member: ${error.message}`);
  }

  if (!profiles.length) return [];

  const memberIds = profiles.map((profile) => profile.id);
  let memberships;
  try {
    const batches = splitIntoBatches(memberIds, MEMBER_ID_BATCH_SIZE);
    memberships = (await Promise.all(batches.map((ids) => fetchAllPages(() => supabase
      .from("membership_accounts")
      .select("id, member_id, plan_id, plan_name, status, started_at, expires_at, created_at")
      .in("member_id", ids)
      .order("created_at", { ascending: false })))))
      .flat();
  } catch (error) {
    throw new Error(`Gagal mengambil membership Member: ${error.message}`);
  }

  const recordsByMember = new Map();
  for (const record of memberships) {
    const records = recordsByMember.get(record.member_id) || [];
    records.push(record);
    recordsByMember.set(record.member_id, records);
  }

  const now = Date.now();
  return profiles.map((profile) => {
    const records = recordsByMember.get(profile.id) || [];
    const activeRecord = records.find((record) => mapMembershipStatus(record, now) === "Aktif");
    const membership = activeRecord || records[0] || null;

    return {
      id: profile.id,
      name: profile.full_name || "Member BugarHub",
      email: profile.email || "",
      phone: profile.phone || "",
      accountStatus: profile.status,
      membershipType: membership?.plan_name || "Belum ada membership",
      membershipStatus: mapMembershipStatus(membership, now),
      membershipStartedAt: membership?.started_at || null,
      membershipExpiresAt: membership?.expires_at || null,
      createdAt: profile.created_at,
    };
  });
}

export async function updateAdminMemberStatus(memberId, status) {
  if (!memberId) throw new Error("ID Member tidak ditemukan.");
  if (!["active", "inactive", "suspended"].includes(status)) {
    throw new Error("Status akun Member tidak valid.");
  }
  const { error } = await supabase.rpc("admin_set_user_access", {
    p_user_id: memberId,
    p_role: "member",
    p_status: status,
  });
  if (error) {
    throw new Error(`Gagal mengubah status akun Member: ${error.message}`);
  }
  return true;
}
