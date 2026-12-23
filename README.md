# BugarHub

Aplikasi manajemen gym dan kebugaran berbasis web untuk **Member**, **Personal Trainer / Coach**, dan **Admin**.

## Arsitektur Sistem

- **Frontend:** React 19 + Vite + Tailwind CSS + React Router (`src/`)
- **Backend API:** Laravel 12 REST API (`backend/`) — 72 endpoint API dengan verifikasi JWT Supabase (`ECC P-256` JWKS) dan middleware role (`member`, `trainer`, `admin`)
- **Database, Auth & Storage:** Supabase PostgreSQL (`public.*`), Supabase Auth, dan Supabase Storage (`avatars.`)
- **Payment Gateway:** Midtrans Core API (QRIS & Virtual Account berbagai bank + verifikasi webhook SHA-512)

---

## Cara Menjalankan di Lokal

### 1. Prasyarat
- **Node.js** >= 20 & **npm**
- **PHP** >= 8.2 (dengan ekstensi `pdo_pgsql`, `pgsql`, `openssl` aktif di `php.ini`) & **Composer**

### 2. Konfigurasi Environment
1. **Frontend (`.env.local`)** di root project:
   ```env
   VITE_API_BASE_URL=http://127.0.0.1:8000/api
   VITE_SUPABASE_URL=https://<project-ref>.supabase.co
   VITE_SUPABASE_ANON_KEY=<supabase-publishable-key>
   ```
2. **Backend (`backend/.env`)**: salin dari `backend/.env.example`, lalu isi koneksi Supabase PostgreSQL (`DB_HOST`, `DB_PORT=5432`, `DB_DATABASE=postgres`, `DB_USERNAME`, `DB_PASSWORD`), Supabase keys (`SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`), dan Midtrans (`MIDTRANS_SERVER_KEY`, `MIDTRANS_IS_PRODUCTION=false`).

### 3. Install & Jalankan
```bash
# Install dependency frontend & backend (cukup sekali)
npm install
cd backend && composer install && cd ..

# Jalankan Frontend (http://localhost:5173) + Backend Laravel (http://127.0.0.1:8000) sekaligus
npm run dev:all
```

Perintah terpisah bila dibutuhkan:
- `npm run dev` — jalankan Frontend (Vite) saja
- `npm run dev:backend` — jalankan Backend Laravel (`php artisan serve`) saja
- `npm run lint` — cek ESLint frontend
- `npm run build` — build production frontend
- `cd backend && php artisan test` — jalankan test suite backend (25 PHPUnit tests)

---

## Struktur Folder Utama

```text
BugarHub/
├── src/                                  # Frontend React (Vite + Tailwind CSS)
│   ├── App.jsx                           # Daftar semua route & proteksi role (Public, Member, Trainer, Admin)
│   ├── lib/
│   │   ├── apiClient.js                  # HTTP client ke Laravel API + refresh token & GET cache
│   │   └── supabaseClient.js             # Khusus link recovery reset password admin
│   ├── components/                       # Komponen UI bersama (Header, Sidebar, Bell Notifikasi, Route Guard)
│   ├── hooks/                            # Custom React hooks (notifikasi member & pending order)
│   ├── utils/                            # Layer fetch API & helper data per modul
│   ├── assets/                           # Gambar/aset yang dipakai di aplikasi
│   └── pages/
│       ├── public/                       # Halaman publik & autentikasi (Landing, Login, Register, Forgot, OTP)
│       ├── member/                       # Halaman Member (Dashboard, Kelas, Book PT, Jadwal Saya, Membership, Profil, Settings)
│       ├── trainer/                      # Halaman Trainer/Coach (Dashboard, Jadwal, Booking PT, Kelas, Statistik, Profil)
│       └── admin/                        # Halaman Admin (Login, Dashboard, Member, Trainer, Jadwal Kelas, Approval PT, Laporan, Profil)
│
├── backend/                              # Backend REST API (Laravel 12)
│   ├── routes/api.php                    # Registrasi seluruh endpoint /api/*
│   ├── config/
│   │   ├── database.php                  # Koneksi PostgreSQL Supabase (persistent PDO)
│   │   ├── cors.php                      # Konfigurasi CORS frontend <-> backend
│   │   └── services.php                  # Konfigurasi Supabase & Midtrans
│   ├── app/
│   │   ├── Http/
│   │   │   ├── Middleware/
│   │   │   │   ├── VerifySupabaseJwt.php # Validasi JWT Supabase (JWKS ES256)
│   │   │   │   └── EnsureUserRole.php    # Validasi role & status aktif (member/trainer/admin)
│   │   │   └── Controllers/Api/
│   │   │       ├── AuthController.php    # Login, Register, Refresh, Me, Logout, Password
│   │   │       ├── HealthController.php  # Cek status server & koneksi DB (/api/health)
│   │   │       ├── Member/               # Profil, Settings, Notifikasi, Kelas, PT, Membership, Midtrans
│   │   │       ├── Trainer/              # Profil, Izin Kelas, Workspace Kelas & PT
│   │   │       ├── Admin/                # Dashboard, Laporan, Member, Trainer, Kelas, Approval, Profil
│   │   │       └── Webhook/              # MidtransWebhookController (verifikasi SHA-512)
│   │   └── Services/                     # Logika bisnis (Auth, Schedule, Membership, Midtrans, Supabase)
│   └── tests/Feature/                    # Automated feature tests (Auth, Member, Midtrans, Trainer & Admin)
│
├── scripts/dev-all.mjs                   # Script menjalankan Vite + Laravel bersamaan (npm run dev:all)
├── docs/BugarHub.postman_collection.json # Koleksi Postman v2.1 (72 endpoint; publik: https://www.postman.com/devnaz42-3510732/devnaz-s-workspace/collection/sxodpgb/bugarhub-restful-api-72-endpoints-final-uas)
├── supabase/migrations/                  # Skema & migrasi SQL database Supabase PostgreSQL (termasuk 22 index)
└── archive/                              # Arsip referensi desain & fungsi lama (tidak dipakai runtime web)
```

---

## Peta Lokasi Fitur (Panduan Presentasi)

Gunakan tabel ini untuk langsung membuka file kode ketika ditanya lokasi implementasi suatu fitur:

| Fitur | Halaman Frontend (`src/`) | API / Controller Backend (`backend/`) | Endpoint API & Tabel DB |
| --- | --- | --- | --- |
| **Routing & Proteksi Role** | `src/App.jsx`<br>`src/components/RequireMemberRoute.jsx`<br>`src/components/MembershipRequiredRoute.jsx` | `app/Http/Middleware/VerifySupabaseJwt.php`<br>`app/Http/Middleware/EnsureUserRole.php` | Middleware `supabase.auth` & `role:*`<br>Tabel: `profiles` |
| **Login, Register & Auth** | `src/pages/public/LoginPage.jsx`<br>`src/pages/public/RegisterPage.jsx`<br>`src/pages/public/ForgotPasswordPage.jsx`<br>`src/pages/admin/AdminLoginPage.jsx`<br>`src/lib/apiClient.js` | `app/Http/Controllers/Api/AuthController.php`<br>`app/Services/Supabase/SupabaseAuthService.php`<br>`app/Services/Supabase/SupabaseJwtVerifier.php` | `POST /api/auth/login`, `/register`, `/refresh`, `/logout`, `GET /api/auth/me`<br>Tabel: `auth.users`, `profiles` |
| **Dashboard Member** | `src/pages/member/MemberDashboard.jsx`<br>`src/components/MemberHeader.jsx` | `app/Http/Controllers/Api/Member/MemberMembershipController.php`<br>`app/Http/Controllers/Api/Member/MemberClassController.php` | `GET /api/member/membership`, `/classes`, `/class-reservations`<br>Tabel: `membership_accounts`, `member_entitlements`, `class_reservations` |
| **Notifikasi Lonceng & Pengingat Kelas H-1 Jam** | `src/components/MemberNotificationBell.jsx`<br>`src/hooks/useMemberNotifications.js`<br>`src/utils/memberNotificationData.js` | `app/Http/Controllers/Api/Member/MemberNotificationController.php` | `GET /api/member/notifications/context`<br>Tabel: `class_reservations`, `pt_bookings`, `membership_accounts`, `user_settings` |
| **Jadwal Kelas & Reservasi Member** | `src/pages/member/JadwalKelasPage.jsx`<br>`src/pages/member/JadwalSayaPage.jsx`<br>`src/utils/classSupabaseData.js` | `app/Http/Controllers/Api/Member/MemberClassController.php`<br>`app/Services/Member/MemberScheduleService.php` | `GET /api/member/classes`, `POST /api/member/classes/{id}/book`, `DELETE /api/member/class-reservations/{id}`<br>Tabel: `classes`, `class_reservations` |
| **Booking Personal Trainer (PT)** | `src/pages/member/BookPTPage.jsx`<br>`src/pages/member/JadwalSayaPage.jsx`<br>`src/utils/ptBookingSupabaseData.js` | `app/Http/Controllers/Api/Member/MemberPtBookingController.php`<br>`app/Services/Member/MemberScheduleService.php` | `GET /api/member/trainers`, `POST /api/member/pt-bookings`, `POST /api/member/pt-bookings/{id}/cancel-request`<br>Tabel: `trainer_profiles`, `pt_bookings`, `member_entitlements` |
| **Membership & Pembayaran Midtrans (QRIS / VA)** | `src/pages/member/MembershipPages.jsx`<br>`src/components/PaymentChannelDropdown.jsx`<br>`src/components/PendingPaymentNotice.jsx`<br>`src/utils/membershipSupabaseData.js` | `app/Http/Controllers/Api/Member/MemberMembershipController.php`<br>`app/Http/Controllers/Api/Member/MidtransPaymentController.php`<br>`app/Http/Controllers/Api/Webhook/MidtransWebhookController.php`<br>`app/Services/Membership/MembershipOrderService.php`<br>`app/Services/Midtrans/MidtransClient.php` | `GET /api/membership/catalog`, `POST /api/member/membership/orders`, `POST /api/member/payments/midtrans/charge`, `/sync`, `/cancel`, `POST /api/webhooks/midtrans`<br>Tabel: `membership_plans`, `pt_token_packages`, `membership_orders`, `membership_order_items`, `membership_transactions`, `membership_accounts` |
| **Profil Member, Upload Avatar & Settings** | `src/pages/member/MemberProfilePage.jsx`<br>`src/pages/member/MemberSettingsPage.jsx` | `app/Http/Controllers/Api/Member/MemberProfileController.php`<br>`app/Http/Controllers/Api/Member/MemberSettingsController.php`<br>`app/Services/Supabase/SupabaseStorageService.php` | `GET/PATCH /api/member/profile`, `POST/DELETE /api/member/profile/avatar`, `GET/PUT /api/member/settings`<br>Tabel: `profiles`, `user_settings`, Storage `avatars` |
| **Panel Trainer / Coach** | `src/pages/trainer/TrainerDashboardPage.jsx`<br>`src/pages/trainer/TrainerSchedulePage.jsx`<br>`src/pages/trainer/TrainerBookingsPage.jsx`<br>`src/pages/trainer/TrainerClassesPage.jsx`<br>`src/pages/trainer/TrainerStatisticsPage.jsx`<br>`src/pages/trainer/TrainerProfilePage.jsx` | `app/Http/Controllers/Api/Trainer/TrainerWorkspaceController.php`<br>`app/Http/Controllers/Api/Trainer/TrainerProfileController.php` | `GET/POST/PATCH /api/trainer/classes`, `GET /api/trainer/pt-bookings`, `POST /api/trainer/pt-bookings/{id}/complete`, `POST /api/trainer/requests/*`<br>Tabel: `trainer_profiles`, `classes`, `pt_bookings`, `trainer_admin_requests` |
| **Panel Admin (Dashboard, Member, Trainer, Kelas, Approval & Laporan)** | `src/pages/admin/AdminDashboardPage.jsx`<br>`src/pages/admin/AdminMembersPage.jsx`<br>`src/pages/admin/AdminTrainersPage.jsx`<br>`src/pages/admin/AdminClassSchedulePage.jsx`<br>`src/pages/admin/AdminPTCancellationsPage.jsx`<br>`src/pages/admin/AdminReportsPage.jsx`<br>`src/pages/admin/AdminProfilePage.jsx` | `app/Http/Controllers/Api/Admin/AdminDashboardController.php`<br>`app/Http/Controllers/Api/Admin/AdminMembersController.php`<br>`app/Http/Controllers/Api/Admin/AdminTrainersController.php`<br>`app/Http/Controllers/Api/Admin/AdminClassesController.php`<br>`app/Http/Controllers/Api/Admin/AdminRequestsController.php`<br>`app/Http/Controllers/Api/Admin/AdminProfileController.php` | `GET /api/admin/dashboard`, `/reports/sales`, `/members`, `/trainers`, `/classes`, `/trainer-requests`, `/pt-cancellations`<br>Tabel: `profiles`, `membership_accounts`, `membership_orders`, `trainer_profiles`, `classes`, `pt_bookings`, `trainer_admin_requests` |
| **Koneksi Database & Health Check** | `src/lib/apiClient.js` | `backend/config/database.php`<br>`backend/.env`<br>`app/Http/Controllers/Api/HealthController.php` | `GET /api/health`<br>Driver: `pgsql` (Supabase Session Pooler port `5432`) |
