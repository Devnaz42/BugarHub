import { createClient } from "npm:@supabase/supabase-js@2";

const corsHeaders = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const jsonResponse = (body: unknown, status = 200) => new Response(JSON.stringify(body), {
  status,
  headers: { ...corsHeaders, "Content-Type": "application/json" },
});

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return jsonResponse({ error: "Method not allowed." }, 405);

  try {
    const authHeader = req.headers.get("Authorization");
    const supabaseUrl = Deno.env.get("SUPABASE_URL");
    const anonKey = Deno.env.get("SUPABASE_ANON_KEY");
    const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
    if (!authHeader || !supabaseUrl || !anonKey || !serviceRoleKey) {
      return jsonResponse({ error: "Sesi atau konfigurasi Supabase tidak tersedia." }, 401);
    }
    const callerClient = createClient(supabaseUrl, anonKey, {
      auth: { autoRefreshToken: false, persistSession: false },
      global: { headers: { Authorization: authHeader } },
    });
    const { data: { user }, error: authError } = await callerClient.auth.getUser();
    if (authError || !user) return jsonResponse({ error: "Sesi login tidak valid." }, 401);
    const adminClient = createClient(supabaseUrl, serviceRoleKey, {
      auth: { autoRefreshToken: false, persistSession: false },
    });
    const { data: callerProfile, error: callerError } = await adminClient
      .from("profiles").select("role, status").eq("id", user.id).maybeSingle();
    if (callerError) throw callerError;
    if (callerProfile?.role !== "admin" || callerProfile.status !== "active") {
      return jsonResponse({ error: "Hanya admin aktif yang dapat mengelola akun trainer." }, 403);
    }

    const payload = await req.json().catch(() => ({}));
    const action = String(payload?.action || "");
    const trainerId = String(payload?.trainerId || "");
    if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i.test(trainerId)) {
      return jsonResponse({ error: "ID trainer tidak valid." }, 400);
    }
    const { data: trainer, error: trainerLookupError } = await adminClient
      .from("profiles").select("id, role, email").eq("id", trainerId).maybeSingle();
    if (trainerLookupError) throw trainerLookupError;
    if (!trainer || trainer.role !== "trainer") return jsonResponse({ error: "Akun trainer tidak ditemukan." }, 404);

    if (action === "update") {
      const email = String(payload?.email || "").trim().toLowerCase();
      const status = String(payload?.status || "");
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
        return jsonResponse({ error: "Masukkan alamat email yang valid." }, 400);
      }
      if (!["active", "inactive", "suspended"].includes(status)) {
        return jsonResponse({ error: "Status akun trainer tidak valid." }, 400);
      }
      const { error: authStatusError } = await adminClient.auth.admin.updateUserById(trainerId, {
        ban_duration: status === "active" ? "none" : "876000h",
      });
      if (authStatusError) return jsonResponse({ error: `Status login Auth gagal diperbarui: ${authStatusError.message}` }, 400);
      if (email !== String(trainer.email || "").toLowerCase()) {
        const { error: authUpdateError } = await adminClient.auth.admin.updateUserById(trainerId, {
          email,
          email_confirm: true,
        });
        if (authUpdateError) return jsonResponse({ error: authUpdateError.message }, 400);
      }
      const { error: profileError } = await adminClient.from("profiles")
        .update({ status }).eq("id", trainerId).eq("role", "trainer");
      if (profileError) throw profileError;
      const { error: trainerProfileError } = await adminClient.from("trainer_profiles")
        .update({ status }).eq("user_id", trainerId);
      if (trainerProfileError) throw trainerProfileError;
      return jsonResponse({ trainerId, email, status });
    }

    if (action === "delete") {
      const [trainerClasses, createdClasses, ptBookings] = await Promise.all([
        adminClient.from("classes").select("id", { count: "exact", head: true }).eq("trainer_id", trainerId),
        adminClient.from("classes").select("id", { count: "exact", head: true }).eq("created_by", trainerId),
        adminClient.from("pt_bookings").select("id", { count: "exact", head: true }).eq("trainer_id", trainerId),
      ]);
      const dependencyError = trainerClasses.error || createdClasses.error || ptBookings.error;
      if (dependencyError) throw dependencyError;
      if ((trainerClasses.count || 0) + (createdClasses.count || 0) + (ptBookings.count || 0) > 0) {
        return jsonResponse({ error: "Akun ini memiliki jadwal atau riwayat booking. Ubah status menjadi Tidak aktif agar riwayat tetap tersimpan." }, 409);
      }
      const { data: avatarFiles, error: avatarListError } = await adminClient.storage
        .from("avatars.").list(trainerId, { limit: 100 });
      if (avatarListError) throw avatarListError;
      const { error: deleteError } = await adminClient.auth.admin.deleteUser(trainerId);
      if (deleteError) throw deleteError;
      if (avatarFiles?.length) {
        const paths = avatarFiles.filter((file) => file.name).map((file) => `${trainerId}/${file.name}`);
        if (paths.length) {
          const { error: avatarDeleteError } = await adminClient.storage.from("avatars.").remove(paths);
          if (avatarDeleteError) console.error("Trainer avatar cleanup failed:", avatarDeleteError);
        }
      }
      return jsonResponse({ trainerId, deleted: true });
    }

    return jsonResponse({ error: "Aksi akun trainer tidak dikenal." }, 400);
  } catch (error) {
    console.error("manage-trainer-account error:", error);
    return jsonResponse({ error: error instanceof Error ? error.message : "Akun trainer gagal diperbarui." }, 500);
  }
});
