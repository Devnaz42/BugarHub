BEGIN;

-- Tambahkan kolom bonus token pada katalog membership.
ALTER TABLE public.membership_plans
ADD COLUMN IF NOT EXISTS bonus_tokens
integer NOT NULL DEFAULT 0;

-- Tambahkan snapshot bonus token pada detail pesanan.
ALTER TABLE public.membership_order_items
ADD COLUMN IF NOT EXISTS bonus_tokens
integer NOT NULL DEFAULT 0;

-- Samakan harga, durasi, deskripsi, dan bonus
-- dengan ketentuan paket BugarHub.
UPDATE public.membership_plans
SET
    price = CASE
        WHEN lower(name) LIKE '%bronze%' THEN 150000
        WHEN lower(name) LIKE '%silver%' THEN 300000
        WHEN lower(name) LIKE '%gold%' THEN 500000
        ELSE price
    END,

    duration_days = 30,

    bonus_tokens = CASE
        WHEN lower(name) LIKE '%bronze%' THEN 0
        WHEN lower(name) LIKE '%silver%' THEN 1
        WHEN lower(name) LIKE '%gold%' THEN 3
        ELSE bonus_tokens
    END,

    description = 'Paket keanggotaan gym selama satu bulan.'

WHERE lower(name) LIKE '%bronze%'
   OR lower(name) LIKE '%silver%'
   OR lower(name) LIKE '%gold%';

COMMIT;