BEGIN;

-- =====================================================
-- KOLOM PEMBAYARAN MIDTRANS CORE API PADA MEMBERSHIP_ORDERS
-- Menyimpan instruksi QRIS, Virtual Account, Mandiri e-channel,
-- dan E-Wallet agar tetap konsisten saat user keluar/masuk web.
-- =====================================================

ALTER TABLE public.membership_orders
  ADD COLUMN IF NOT EXISTS midtrans_order_id text,
  ADD COLUMN IF NOT EXISTS midtrans_transaction_id text,
  ADD COLUMN IF NOT EXISTS payment_channel text,
  ADD COLUMN IF NOT EXISTS payment_qr_url text,
  ADD COLUMN IF NOT EXISTS payment_qr_string text,
  ADD COLUMN IF NOT EXISTS payment_va_number text,
  ADD COLUMN IF NOT EXISTS payment_biller_code text,
  ADD COLUMN IF NOT EXISTS payment_bill_key text,
  ADD COLUMN IF NOT EXISTS payment_deeplink_url text,
  ADD COLUMN IF NOT EXISTS payment_charge_updated_at timestamptz;

CREATE UNIQUE INDEX IF NOT EXISTS membership_orders_midtrans_order_id_uidx
  ON public.membership_orders (midtrans_order_id)
  WHERE midtrans_order_id IS NOT NULL;

CREATE INDEX IF NOT EXISTS membership_orders_midtrans_tx_id_idx
  ON public.membership_orders (midtrans_transaction_id)
  WHERE midtrans_transaction_id IS NOT NULL;

COMMIT;
