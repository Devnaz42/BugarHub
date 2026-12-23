-- =====================================================
-- Query Performance Composite Indexes (BugarHub)
-- Mengoptimalkan operasi pencarian (search), penyaringan
-- (filtering), join FK, dan paginasi pada tabel utama.
-- =====================================================

-- 1. Profiles: filter berdasarkan role & status akun + sorting nama
CREATE INDEX IF NOT EXISTS profiles_role_status_name_idx
  ON public.profiles (role, status, full_name);

-- 2. Classes: filter kelas published berdasarkan tanggal & jam mulai
CREATE INDEX IF NOT EXISTS classes_status_date_time_idx
  ON public.classes (status, class_date, start_time);

-- 3. Classes: daftar jadwal kelas per trainer
CREATE INDEX IF NOT EXISTS classes_trainer_date_idx
  ON public.classes (trainer_id, class_date, start_time);

-- 4. Class Reservations: riwayat reservasi per member & daftar peserta kelas
CREATE INDEX IF NOT EXISTS class_reservations_member_status_idx
  ON public.class_reservations (member_id, status, joined_at DESC);

CREATE INDEX IF NOT EXISTS class_reservations_class_status_idx
  ON public.class_reservations (class_id, status);

-- 5. PT Bookings: cek bentrok slot per trainer + riwayat booking member
CREATE INDEX IF NOT EXISTS pt_bookings_trainer_date_time_idx
  ON public.pt_bookings (trainer_id, booking_date, start_time);

CREATE INDEX IF NOT EXISTS pt_bookings_member_status_idx
  ON public.pt_bookings (member_id, status, booking_date DESC);

-- 6. Membership Accounts & Orders: cek status membership aktif & riwayat transaksi
CREATE INDEX IF NOT EXISTS membership_accounts_member_status_exp_idx
  ON public.membership_accounts (member_id, status, expires_at DESC);

CREATE INDEX IF NOT EXISTS membership_orders_member_status_created_idx
  ON public.membership_orders (member_id, payment_status, created_at DESC);
