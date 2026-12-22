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

  let createdUserId: string | null = null;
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
    const { data: callerProfile, error: callerProfileError } = await adminClient
      .from("profiles")
      .select("role, status")
      .eq("id", user.id)
      .maybeSingle();
    if (callerProfileError) throw callerProfileError;
    if (callerProfile?.role !== "admin" || callerProfile.status !== "active") {
      return jsonResponse({ error: "Hanya admin aktif yang dapat membuat akun trainer." }, 403);
    }

    const payload = await req.json().catch(() => ({}));
    const email = String(payload?.email || "").trim().toLowerCase();
    const fullName = String(payload?.fullName || "").trim();
    const password = String(payload?.password || "");
    const phone = String(payload?.phone || "").trim();
    const bio = String(payload?.bio || "").trim();
    const experienceYears = Number(payload?.experienceYears);
    const specializations = Array.isArray(payload?.specializations)
      ? payload.specializations.map((item: unknown) => String(item).trim()).filter(Boolean).slice(0, 20)
      : [];

    if (!email || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) {
      return jsonResponse({ error: "Masukkan alamat email yang valid." }, 400);
    }
    if (!fullName || fullName.length > 120) {
      return jsonResponse({ error: "Nama trainer wajib diisi (maksimal 120 karakter)." }, 400);
    }
    if (password.length < 8) {
      return jsonResponse({ error: "Kata sandi sementara minimal 8 karakter." }, 400);
    }
    if (!Number.isInteger(experienceYears) || experienceYears < 0 || experienceYears > 60) {
      return jsonResponse({ error: "Pengalaman harus berupa angka 0 sampai 60 tahun." }, 400);
    }

    const { data: created, error: createError } = await adminClient.auth.admin.createUser({
      email,
      password,
      email_confirm: true,
      user_metadata: { full_name: fullName, phone },
    });
    if (createError) return jsonResponse({ error: createError.message }, 400);
    if (!created.user) throw new Error("Supabase tidak mengembalikan akun trainer baru.");
    createdUserId = created.user.id;

    const { data: savedProfile, error: profileError } = await adminClient
      .from("profiles")
      .update({ full_name: fullName, phone: phone || null, avatar_url: null, role: "trainer", status: "active" })
      .eq("id", createdUserId)
      .select("id")
      .maybeSingle();
    if (profileError) throw profileError;
    if (!savedProfile) throw new Error("Profil akun tidak terbentuk setelah akun Auth dibuat.");

    const { error: trainerError } = await adminClient.from("trainer_profiles").insert({
      user_id: createdUserId,
      bio: bio || null,
      experience_years: experienceYears,
      specializations,
      permitted_class_types: [],
      avatar_url: null,
      status: "active",
    });
    if (trainerError) throw trainerError;

    return jsonResponse({ userId: createdUserId, email, fullName }, 201);
  } catch (error) {
    if (createdUserId) {
      const supabaseUrl = Deno.env.get("SUPABASE_URL");
      const serviceRoleKey = Deno.env.get("SUPABASE_SERVICE_ROLE_KEY");
      if (supabaseUrl && serviceRoleKey) {
        const adminClient = createClient(supabaseUrl, serviceRoleKey, {
          auth: { autoRefreshToken: false, persistSession: false },
        });
        const { error: rollbackError } = await adminClient.auth.admin.deleteUser(createdUserId);
        if (rollbackError) console.error("Trainer account rollback failed:", rollbackError);
      }
    }
    console.error("create-trainer-account error:", error);
    return jsonResponse({ error: error instanceof Error ? error.message : "Akun trainer gagal dibuat." }, 500);
  }
});
