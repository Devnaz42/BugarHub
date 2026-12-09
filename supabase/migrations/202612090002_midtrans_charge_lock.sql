BEGIN;

-- =====================================================
-- KUNCI ATOMIK UNTUK MENCEGAH DOUBLE-CHARGE MIDTRANS
-- Mencegah dua request charge bersamaan membuat tagihan ganda.
-- =====================================================

ALTER TABLE public.membership_orders
  ADD COLUMN IF NOT EXISTS payment_charge_in_progress_at timestamptz,
  ADD COLUMN IF NOT EXISTS payment_charge_lock_token text;

COMMIT;
