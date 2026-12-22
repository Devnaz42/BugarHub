import { useEffect, useState } from "react";
import { Navigate, Outlet } from "react-router-dom";
import { apiGetMe, clearAuthSession, getAccessToken } from "../lib/apiClient";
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
        if (!getAccessToken()) {
          if (isMounted) {
            setRedirectPath("/login");
            setStatus("denied");
          }
          return;
        }

        const profile = await apiGetMe();

        if (!profile) {
          clearAuthSession();
          if (isMounted) {
            setRedirectPath("/login");
            setStatus("denied");
          }
          return;
        }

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

        const memberName =
          profile.full_name?.trim() ||
          profile.email?.split("@")[0] ||
          "Member";

        const memberData = {
          id: profile.id,
          name: memberName,
          email: profile.email || "",
          identityEmail: profile.email || "",
          phone: profile.phone || "",
          avatarUrl: profile.avatar_url || "",
          role: profile.role,
          provider: profile.provider || "Email",
          initials: getMemberInitials(memberName),
        };

        window.sessionStorage.setItem(
          DEMO_MEMBER_SESSION_KEY,
          JSON.stringify(memberData)
        );

        if (isMounted) {
          setStatus("allowed");
        }
      } catch (error) {
        console.error("Member route error:", error);
        if (error?.status === 401 || error?.status === 403) {
          clearAuthSession();
        }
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
