import { useEffect, useState } from "react";
import { Navigate, Route, Routes } from "react-router-dom";
import { clearStaffSessions, getStaffSession } from "./utils/staffSession";
import { supabase } from "./lib/supabaseClient";
import MembershipRequiredRoute from "./components/MembershipRequiredRoute";
import RequireMemberRoute from "./components/RequireMemberRoute";

// Public pages
import LandingPage from "./pages/LandingPage";
import LoginPage from "./pages/LoginPage";
import RegisterPage from "./pages/RegisterPage";
import ForgotPasswordPage from "./pages/ForgotPasswordPage";
import OTPVerificationPage from "./pages/OTPVerificationPage";

// Member pages
import MemberDashboard from "./pages/MemberDashboard";
import BookPTPage from "./pages/BookPTPage";
import JadwalKelasPage from "./pages/JadwalKelasPage";
import LatihanPage from "./pages/LatihanPage";
import JadwalSayaPage from "./pages/JadwalSayaPage";
import MemberProfilePage from "./pages/MemberProfilePage";
import MemberSettingsPage from "./pages/MemberSettingsPage";
import { MembershipPage, MembershipPaymentPage, MembershipQrisPage, MembershipVirtualAccountPage, MembershipSuccessPage } from "./pages/MembershipPages";

// Staff pages
import AdminLoginPage from "./pages/admin/AdminLoginPage";
import AdminDashboardPage from "./pages/admin/AdminDashboardPage";
import AdminMembersPage from "./pages/admin/AdminMembersPage";
import AdminTrainersPage from "./pages/admin/AdminTrainersPage";
import AdminClassSchedulePage from "./pages/admin/AdminClassSchedulePage";
import AdminReportsPage from "./pages/admin/AdminReportsPage";
import AdminProfilePage from "./pages/admin/AdminProfilePage";
import AdminPTCancellationsPage from "./pages/admin/AdminPTCancellationsPage";
import AdminResetPasswordPage from "./pages/admin/AdminResetPasswordPage";
import TrainerDashboardPage from "./pages/TrainerDashboardPage";
import TrainerSchedulePage from "./pages/trainer/TrainerSchedulePage";
import TrainerBookingsPage from "./pages/trainer/TrainerBookingsPage";
import TrainerClassesPage from "./pages/trainer/TrainerClassesPage";
import TrainerStatisticsPage from "./pages/trainer/TrainerStatisticsPage";
import TrainerProfilePage from "./pages/TrainerProfilePage";

function RequireStaffRole({ role, children }) {
  const session = getStaffSession();
  const userId = session?.id;
  const [authorized, setAuthorized] = useState(null);

  useEffect(() => {
    if (!userId || session?.role !== role) return undefined;
    let isMounted = true;
    let isChecking = false;

    async function checkStaffStatus() {
      if (isChecking) return;
      isChecking = true;
      try {
        const { data: { user }, error: authError } = await supabase.auth.getUser();
        if (authError || !user || user.id !== userId) throw new Error("Sesi staf tidak valid.");
        const { data: profile, error: profileError } = await supabase
          .from("profiles").select("role, status").eq("id", userId).maybeSingle();
        if (profileError || !profile || profile.role !== role || profile.status !== "active") {
          throw new Error("Akun staf tidak aktif.");
        }
        if (role === "trainer") {
          const { data: trainerProfile, error: trainerError } = await supabase
            .from("trainer_profiles").select("status").eq("user_id", userId).maybeSingle();
          if (trainerError || !trainerProfile || trainerProfile.status !== "active") {
            throw new Error("Akun trainer tidak aktif.");
          }
        }
        if (isMounted) setAuthorized(true);
      } catch {
        await supabase.auth.signOut().catch(() => {});
        clearStaffSessions();
        if (isMounted) setAuthorized(false);
      } finally {
        isChecking = false;
      }
    }

    checkStaffStatus();
    const intervalId = window.setInterval(checkStaffStatus, 10000);
    return () => {
      isMounted = false;
      window.clearInterval(intervalId);
    };
  }, [role, session?.role, userId]);

  if (!session) return <Navigate to="/admin/login" replace />;
  if (session.role !== role) {
    return <Navigate to={session.role === "trainer" ? "/trainer/dashboard" : "/admin/dashboard"} replace />;
  }
  if (authorized === false) return <Navigate to="/admin/login" replace />;
  if (authorized !== true) return <div className="flex min-h-screen items-center justify-center bg-[#f8fafc] text-sm text-[#7b899e]">Memeriksa status akun…</div>;

  return children;
}

function App() {
  return (
    <Routes>
      {/* Public pages */}
      <Route path="/" element={<LandingPage />} />
      <Route path="/login" element={<LoginPage />} />
      <Route path="/register" element={<RegisterPage />} />
      <Route path="/forgot-password" element={<ForgotPasswordPage />} />
      <Route path="/verify-otp" element={<OTPVerificationPage />} />

{/* Member pages - protected by Supabase authentication */}
<Route element={<RequireMemberRoute />}>
  <Route path="/dashboard" element={<MemberDashboard />} />

  <Route
    path="/book-pt"
    element={
      <MembershipRequiredRoute>
        <BookPTPage />
      </MembershipRequiredRoute>
    }
  />

  <Route
    path="/jadwal"
    element={
      <MembershipRequiredRoute>
        <JadwalKelasPage />
      </MembershipRequiredRoute>
    }
  />

  <Route path="/jadwal-saya" element={<JadwalSayaPage />} />

  <Route
    path="/latihan"
    element={
      <MembershipRequiredRoute>
        <LatihanPage />
      </MembershipRequiredRoute>
    }
  />

  <Route path="/profile" element={<MemberProfilePage />} />
  <Route path="/settings" element={<MemberSettingsPage />} />
  <Route path="/membership" element={<MembershipPage />} />
  <Route path="/membership/payment" element={<MembershipPaymentPage />} />
  <Route path="/membership/payment/qris" element={<MembershipQrisPage />} />
  <Route path="/membership/payment/va" element={<MembershipVirtualAccountPage />} />
  <Route path="/membership/success" element={<MembershipSuccessPage />} />
</Route>


      {/* One shared staff login for Admin and PT/Coach */}
      <Route path="/admin/login" element={<AdminLoginPage />} />
      <Route path="/admin/reset-password" element={<AdminResetPasswordPage />} />
      {/* Backward-compatible path: old PT/Coach login URLs now use the shared staff form. */}
      <Route path="/trainer/login" element={<Navigate to="/admin/login" replace />} />

      {/* Admin-only workspace */}
      <Route path="/admin/dashboard" element={<RequireStaffRole role="admin"><AdminDashboardPage /></RequireStaffRole>} />
      <Route path="/admin/jadwal-kelas" element={<RequireStaffRole role="admin"><AdminClassSchedulePage /></RequireStaffRole>} />
      <Route path="/admin/members" element={<RequireStaffRole role="admin"><AdminMembersPage /></RequireStaffRole>} />
      <Route path="/admin/trainers" element={<RequireStaffRole role="admin"><AdminTrainersPage /></RequireStaffRole>} />
      <Route path="/admin/reports" element={<RequireStaffRole role="admin"><AdminReportsPage /></RequireStaffRole>} />
      <Route path="/admin/pt-cancellations" element={<RequireStaffRole role="admin"><AdminPTCancellationsPage /></RequireStaffRole>} />
      <Route path="/admin/profile" element={<RequireStaffRole role="admin"><AdminProfilePage /></RequireStaffRole>} />

      {/* PT/Coach-only workspace */}
      <Route path="/trainer/dashboard" element={<RequireStaffRole role="trainer"><TrainerDashboardPage /></RequireStaffRole>} />
      <Route path="/trainer/schedule" element={<RequireStaffRole role="trainer"><TrainerSchedulePage /></RequireStaffRole>} />
      <Route path="/trainer/bookings" element={<RequireStaffRole role="trainer"><TrainerBookingsPage /></RequireStaffRole>} />
      <Route path="/trainer/classes" element={<RequireStaffRole role="trainer"><TrainerClassesPage /></RequireStaffRole>} />
      <Route path="/trainer/statistics" element={<RequireStaffRole role="trainer"><TrainerStatisticsPage /></RequireStaffRole>} />
      <Route path="/trainer/profile" element={<RequireStaffRole role="trainer"><TrainerProfilePage /></RequireStaffRole>} />

      {/* Unknown routes */}
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}

export default App;
