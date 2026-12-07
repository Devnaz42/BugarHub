
BEGIN;

-- =====================================================
-- 1. OTOMATIS MENETAPKAN BATAS PEMBAYARAN 15 MENIT
-- =====================================================

CREATE OR REPLACE FUNCTION public.set_membership_order_expiration()
RETURNS trigger
LANGUAGE plpgsql
SET search_path TO ''
AS $function$
BEGIN
    IF NEW.payment_status = 'pending'
       AND NEW.order_status = 'pending'
       AND NEW.expires_at IS NULL THEN

        NEW.expires_at := now() + interval '15 minutes';

    END IF;

    RETURN NEW;
END;
$function$;

DROP TRIGGER IF EXISTS trg_set_membership_order_expiration
ON public.membership_orders;

CREATE TRIGGER trg_set_membership_order_expiration
BEFORE INSERT ON public.membership_orders
FOR EACH ROW
EXECUTE FUNCTION public.set_membership_order_expiration();


-- =====================================================
-- 2. BACKFILL ORDER LAMA YANG BELUM MEMILIKI EXPIRATION
-- =====================================================

UPDATE public.membership_orders
SET expires_at = created_at + interval '15 minutes',
    updated_at = now()
WHERE payment_status = 'pending'
  AND order_status = 'pending'
  AND expires_at IS NULL;


-- =====================================================
-- 3. FUNGSI EXPIRATION OTOMATIS
-- =====================================================

CREATE OR REPLACE FUNCTION public.expire_pending_membership_orders()
RETURNS integer
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_expired_count integer;
BEGIN

    UPDATE public.membership_orders
    SET payment_status = 'expired',
        order_status = 'expired',
        updated_at = now()
    WHERE payment_status = 'pending'
      AND order_status = 'pending'
      AND expires_at IS NOT NULL
      AND expires_at <= now();

    GET DIAGNOSTICS v_expired_count = ROW_COUNT;

    RETURN v_expired_count;

END;
$function$;


-- =====================================================
-- 4. FUNGSI PEMBATALAN ORDER OLEH MEMBER
-- =====================================================

CREATE OR REPLACE FUNCTION public.cancel_membership_order(
    p_order_id uuid
)
RETURNS text
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_order public.membership_orders%rowtype;
    v_expiration timestamptz;
BEGIN

    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Kamu harus login terlebih dahulu.';
    END IF;

    IF public.current_app_role() IS DISTINCT FROM 'member' THEN
        RAISE EXCEPTION 'Hanya Member yang dapat membatalkan pesanan.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = auth.uid()
          AND p.status = 'active'
    ) THEN
        RAISE EXCEPTION 'Akun Member tidak aktif.';
    END IF;

    -- Ambil order milik Member yang sedang login.
    -- FOR UPDATE mencegah perubahan bersamaan.
    SELECT *
    INTO v_order
    FROM public.membership_orders
    WHERE id = p_order_id
      AND member_id = auth.uid()
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Pesanan tidak ditemukan atau bukan milikmu.';
    END IF;

    -- Order yang sudah dibayar tidak boleh dibatalkan.
    IF v_order.payment_status = 'paid'
       OR v_order.order_status = 'paid' THEN
        RAISE EXCEPTION 'Pesanan yang sudah dibayar tidak dapat dibatalkan.';
    END IF;

    -- Idempotensi untuk pembatalan berulang.
    IF v_order.payment_status = 'cancelled'
       AND v_order.order_status = 'cancelled' THEN
        RETURN 'cancelled';
    END IF;

    IF v_order.payment_status = 'expired'
       AND v_order.order_status = 'expired' THEN
        RETURN 'expired';
    END IF;

    IF v_order.payment_status <> 'pending'
       OR v_order.order_status <> 'pending' THEN
        RAISE EXCEPTION 'Pesanan tidak dapat dibatalkan pada status saat ini.';
    END IF;

    -- Perlindungan untuk order lama yang belum memiliki expires_at.
    v_expiration := COALESCE(
        v_order.expires_at,
        v_order.created_at + interval '15 minutes'
    );

    -- Jika waktu sudah habis, tandai expired.
    IF v_expiration <= now() THEN

        UPDATE public.membership_orders
        SET payment_status = 'expired',
            order_status = 'expired',
            expires_at = v_expiration,
            updated_at = now()
        WHERE id = p_order_id;

        RETURN 'expired';
    END IF;

    -- Batalkan pesanan.
    UPDATE public.membership_orders
    SET payment_status = 'cancelled',
        order_status = 'cancelled',
        updated_at = now()
    WHERE id = p_order_id;

    RETURN 'cancelled';

END;
$function$;


-- =====================================================
-- 5. BATASI HAK AKSES FUNGSI
-- =====================================================

REVOKE ALL ON FUNCTION public.cancel_membership_order(uuid)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.cancel_membership_order(uuid)
TO authenticated;

REVOKE ALL ON FUNCTION public.expire_pending_membership_orders()
FROM PUBLIC, anon, authenticated;


-- =====================================================
-- 6. INDEX UNTUK MEMPERCEPAT PEMERIKSAAN EXPIRATION
-- =====================================================

CREATE INDEX IF NOT EXISTS membership_orders_pending_expires_at_idx
ON public.membership_orders (expires_at)
WHERE payment_status = 'pending'
  AND order_status = 'pending';


-- =====================================================
-- 7. PROSES ORDER LAMA YANG SUDAH KEDALUWARSA
-- =====================================================

SELECT public.expire_pending_membership_orders();


-- =====================================================
-- 8. JADWALKAN PEMERIKSAAN SETIAP SATU MENIT
-- =====================================================

SELECT cron.schedule(
    'expire-pending-membership-orders',
    '* * * * *',
    'SELECT public.expire_pending_membership_orders();'
);

COMMIT;
