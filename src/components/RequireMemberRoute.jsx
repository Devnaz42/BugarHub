
import { useEffect, useState } from "react";
import { Navigate, Outlet } from "react-router-dom";
import { supabase } from "../lib/supabaseClient";
import {
  DEMO_MEMBER_SESSION_KEY,
  getMemberInitials,
} from "../utils/demoData";

export default function RequireMemberRoute() {
  const [status, setStatus] = useState("loading");
  const [redirectPath, setRedirectPath] = useState("/login");

  useEffect(() => {
    let isMounted = true;

    async function checkMemberSession() {
      try {
        // 1. Periksa identitas pengguna melalui Supabase
        const { data: userData, error: userError } =
          await supabase.auth.getUser();

        const user = userData?.user;

        if (userError || !user) {
          if (isMounted) {
            setRedirectPath("/login");
            setStatus("denied");
          }
          return;
        }

        // 2. Ambil profil lengkap dari database
        const { data: profile, error: profileError } = await supabase
          .from("profiles")
          .select("id, full_name, email, phone, role")
          .eq("id", user.id)
          .maybeSingle();

        if (profileError || !profile) {
          console.error("Member profile error:", profileError);

          if (isMounted) {
            setRedirectPath("/login");
            setStatus("denied");
          }
          return;
        }

        // 3. Periksa role pengguna
        if (profile.role !== "member") {
          const destination =
            profile.role === "admin"
              ? "/admin/dashboard"
              : profile.role === "trainer"
                ? "/trainer/dashboard"
                : "/login";

          if (isMounted) {
            setRedirectPath(destination);
            setStatus("denied");
          }
          return;
        }

        // 4. Siapkan identitas member dari Supabase
        const memberName =
          profile.full_name?.trim() ||
          user.email?.split("@")[0] ||
          "Member";

        const memberData = {
          id: profile.id,
          name: memberName,
          email: profile.email || user.email || "",
          identityEmail: user.email || profile.email || "",
          phone: profile.phone || "",
          role: profile.role,
          provider: user.app_metadata?.provider || "Email",
          initials: getMemberInitials(memberName),
        };

        // 5. Pulihkan data untuk Dashboard dan Header
        window.sessionStorage.setItem(
          DEMO_MEMBER_SESSION_KEY,
          JSON.stringify(memberData)
        );

        // 6. Izinkan pengguna masuk
        if (isMounted) {
          setStatus("allowed");
        }
      } catch (error) {
        console.error("Member route error:", error);

        if (isMounted) {
          setRedirectPath("/login");
          setStatus("denied");
        }
      }
    }

    checkMemberSession();

    return () => {
      isMounted = false;
    };
  }, []);

  if (status === "loading") {
    return (
      <main className="flex min-h-screen items-center justify-center bg-[#f6f7f8]">
        <p className="text-sm font-semibold text-[#697077]">
          Memeriksa sesi member...
        </p>
      </main>
    );
  }

  if (status === "denied") {
    return <Navigate to={redirectPath} replace />;
  }

  return <Outlet />;
}
