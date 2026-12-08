
BEGIN;

-- =====================================================
-- 1. MEMBUAT ORDER MEMBERSHIP DAN PT TOKEN
-- Mendukung membership, pt_tokens, dan gabungan keduanya.
-- =====================================================

CREATE OR REPLACE FUNCTION public.create_membership_order(
    p_item_type text,
    p_membership_plan_id uuid DEFAULT NULL::uuid,
    p_token_package_id uuid DEFAULT NULL::uuid,
    p_quantity integer DEFAULT 1,
    p_payment_method text DEFAULT NULL::text
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_order_id uuid;

    v_plan_name text;
    v_plan_price numeric(12,2);
    v_plan_days integer;
    v_plan_bonus integer := 0;

    v_token_name text;
    v_token_price numeric(12,2);
    v_token_amount integer;

    v_has_membership boolean := false;
    v_has_tokens boolean := false;

    v_subtotal numeric(12,2) := 0;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Kamu harus login terlebih dahulu.';
    END IF;

    IF public.current_app_role() <> 'member' THEN
        RAISE EXCEPTION 'Hanya member yang dapat membuat order.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = auth.uid()
          AND p.status = 'active'
    ) THEN
        RAISE EXCEPTION 'Akun member tidak aktif.';
    END IF;

    IF p_quantity IS NULL
       OR p_quantity < 1
       OR p_quantity > 100 THEN
        RAISE EXCEPTION 'Jumlah pembelian harus antara 1 sampai 100.';
    END IF;

    IF p_payment_method IS NOT NULL
       AND p_payment_method NOT IN ('qris', 'virtual_account') THEN
        RAISE EXCEPTION 'Metode pembayaran tidak didukung.';
    END IF;

    IF p_item_type = 'membership' THEN

        IF p_membership_plan_id IS NULL
           OR p_token_package_id IS NOT NULL
           OR p_quantity <> 1 THEN
            RAISE EXCEPTION 'Pilih satu paket membership yang valid.';
        END IF;

        v_has_membership := true;

    ELSIF p_item_type = 'pt_tokens' THEN

        IF p_token_package_id IS NULL
           OR p_membership_plan_id IS NOT NULL THEN
            RAISE EXCEPTION 'Pilih satu paket token PT yang valid.';
        END IF;

        IF NOT EXISTS (
            SELECT 1
            FROM public.membership_accounts ma
            WHERE ma.member_id = auth.uid()
              AND ma.status = 'active'
              AND (ma.started_at IS NULL OR ma.started_at <= now())
              AND (ma.expires_at IS NULL OR ma.expires_at > now())
        ) THEN
            RAISE EXCEPTION
                'Membership harus aktif untuk membeli Token PT saja.';
        END IF;

        v_has_tokens := true;

    ELSIF p_item_type = 'membership_and_tokens' THEN

        IF p_membership_plan_id IS NULL
           OR p_token_package_id IS NULL THEN
            RAISE EXCEPTION
                'Pilih paket membership dan paket token PT.';
        END IF;

        v_has_membership := true;
        v_has_tokens := true;

    ELSE
        RAISE EXCEPTION 'Jenis item tidak didukung.';
    END IF;

    -- Ambil data paket Membership dari database.
    IF v_has_membership THEN

        SELECT
            mp.name,
            mp.price,
            mp.duration_days,
            COALESCE(mp.bonus_tokens, 0)
        INTO
            v_plan_name,
            v_plan_price,
            v_plan_days,
            v_plan_bonus
        FROM public.membership_plans mp
        WHERE mp.id = p_membership_plan_id
          AND mp.is_active = true;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Paket membership tidak ditemukan atau tidak aktif.';
        END IF;

        IF v_plan_days <= 0 OR v_plan_bonus < 0 THEN
            RAISE EXCEPTION 'Data paket membership tidak valid.';
        END IF;

        v_subtotal := v_subtotal + v_plan_price;
    END IF;

    -- Ambil data paket PT Token dari database.
    IF v_has_tokens THEN

        SELECT
            pp.name,
            pp.price,
            pp.token_amount
        INTO
            v_token_name,
            v_token_price,
            v_token_amount
        FROM public.pt_token_packages pp
        WHERE pp.id = p_token_package_id
          AND pp.is_active = true;

        IF NOT FOUND THEN
            RAISE EXCEPTION
                'Paket token PT tidak ditemukan atau tidak aktif.';
        END IF;

        IF v_token_amount <= 0 THEN
            RAISE EXCEPTION 'Jumlah token PT tidak valid.';
        END IF;

        v_subtotal :=
            v_subtotal + (v_token_price * p_quantity);
    END IF;

    -- Buat satu order untuk seluruh item.
    INSERT INTO public.membership_orders (
        member_id,
        subtotal,
        discount,
        total,
        payment_method,
        payment_status,
        order_status
    )
    VALUES (
        auth.uid(),
        v_subtotal,
        0,
        v_subtotal,
        p_payment_method,
        'pending',
        'pending'
    )
    RETURNING id INTO v_order_id;

    -- Simpan detail Membership.
    IF v_has_membership THEN

        INSERT INTO public.membership_order_items (
            order_id,
            item_type,
            membership_plan_id,
            item_name,
            quantity,
            unit_price,
            line_total,
            benefit_days,
            tokens_per_unit,
            bonus_tokens
        )
        VALUES (
            v_order_id,
            'membership',
            p_membership_plan_id,
            v_plan_name,
            1,
            v_plan_price,
            v_plan_price,
            v_plan_days,
            NULL,
            v_plan_bonus
        );

    END IF;

    -- Simpan detail PT Token.
    IF v_has_tokens THEN

        INSERT INTO public.membership_order_items (
            order_id,
            item_type,
            token_package_id,
            item_name,
            quantity,
            unit_price,
            line_total,
            benefit_days,
            tokens_per_unit,
            bonus_tokens
        )
        VALUES (
            v_order_id,
            'pt_tokens',
            p_token_package_id,
            v_token_name,
            p_quantity,
            v_token_price,
            v_token_price * p_quantity,
            NULL,
            v_token_amount,
            0
        );

    END IF;

    RETURN v_order_id;
END;
$function$;


-- =====================================================
-- 2. FINALISASI PEMBAYARAN
-- Mengaktifkan membership dan menambahkan PT credits.
-- Hanya boleh dipanggil backend tepercaya.
-- =====================================================

CREATE OR REPLACE FUNCTION public.finalize_membership_order_payment(
    p_order_id uuid,
    p_provider text,
    p_provider_reference text,
    p_amount numeric,
    p_provider_payload jsonb DEFAULT NULL::jsonb
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_order public.membership_orders%rowtype;
    v_item record;
    v_tokens_added integer := 0;
    v_item_tokens integer;
BEGIN
    IF coalesce(auth.role(), '') <> 'service_role' THEN
        RAISE EXCEPTION
            'Finalisasi pembayaran hanya boleh dipanggil oleh service_role dari backend tepercaya.';
    END IF;

    IF p_provider IS NULL OR length(trim(p_provider)) = 0 THEN
        RAISE EXCEPTION 'Nama payment provider wajib diisi.';
    END IF;

    IF p_provider_reference IS NULL
       OR length(trim(p_provider_reference)) = 0 THEN
        RAISE EXCEPTION 'Referensi transaksi provider wajib diisi.';
    END IF;

    SELECT *
    INTO v_order
    FROM public.membership_orders
    WHERE id = p_order_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Order tidak ditemukan.';
    END IF;

    -- Lindungi dari webhook berulang.
    IF v_order.payment_status = 'paid'
       AND EXISTS (
           SELECT 1
           FROM public.membership_transactions mt
           WHERE mt.order_id = p_order_id
             AND mt.provider_reference = p_provider_reference
       ) THEN
        RETURN;
    END IF;

    IF v_order.payment_status <> 'pending'
       OR v_order.order_status <> 'pending' THEN
        RAISE EXCEPTION
            'Order tidak berada dalam status menunggu pembayaran.';
    END IF;

    IF v_order.expires_at IS NOT NULL
       AND v_order.expires_at < now() THEN
        RAISE EXCEPTION 'Order telah kedaluwarsa.';
    END IF;

    IF p_amount IS NULL OR p_amount <> v_order.total THEN
        RAISE EXCEPTION 'Nominal pembayaran tidak sesuai dengan total order.';
    END IF;

    UPDATE public.membership_orders
    SET payment_status = 'paid',
        order_status = 'paid'
    WHERE id = p_order_id;

    INSERT INTO public.membership_transactions (
        order_id,
        provider,
        provider_reference,
        amount,
        status,
        tokens_added,
        provider_payload
    )
    VALUES (
        p_order_id,
        p_provider,
        p_provider_reference,
        p_amount,
        'paid',
        0,
        p_provider_payload
    );

    -- Proses seluruh item pesanan.
    FOR v_item IN
        SELECT oi.*
        FROM public.membership_order_items oi
        WHERE oi.order_id = p_order_id
        ORDER BY oi.id
    LOOP

        IF v_item.item_type = 'membership' THEN

            IF v_item.benefit_days IS NULL
               OR v_item.benefit_days <= 0 THEN
                RAISE EXCEPTION
                    'Snapshot durasi membership tidak tersedia pada item order %.',
                    v_item.id;
            END IF;

            IF v_item.bonus_tokens IS NULL
               OR v_item.bonus_tokens < 0 THEN
                RAISE EXCEPTION
                    'Jumlah bonus token membership tidak valid.';
            END IF;

            INSERT INTO public.membership_accounts (
                member_id,
                plan_id,
                plan_name,
                status,
                started_at,
                expires_at,
                source_order_id
            )
            VALUES (
                v_order.member_id,
                v_item.membership_plan_id,
                v_item.item_name,
                'active',
                now(),
                now() + make_interval(days => v_item.benefit_days),
                p_order_id
            );

            v_tokens_added :=
                v_tokens_added
                + (v_item.bonus_tokens * v_item.quantity);

        ELSIF v_item.item_type = 'pt_tokens' THEN

            IF v_item.tokens_per_unit IS NULL
               OR v_item.tokens_per_unit <= 0 THEN
                RAISE EXCEPTION
                    'Snapshot jumlah token tidak tersedia pada item order %.',
                    v_item.id;
            END IF;

            v_item_tokens :=
                v_item.tokens_per_unit * v_item.quantity;

            v_tokens_added :=
                v_tokens_added + v_item_tokens;

        ELSE
            RAISE EXCEPTION
                'Jenis item order tidak dikenal: %.',
                v_item.item_type;
        END IF;

    END LOOP;

    -- Tambahkan seluruh token ke saldo Member.
    IF v_tokens_added > 0 THEN

        INSERT INTO public.member_entitlements (
            member_id,
            pt_credits
        )
        VALUES (
            v_order.member_id,
            v_tokens_added
        )
        ON CONFLICT (member_id)
        DO UPDATE SET
            pt_credits =
                public.member_entitlements.pt_credits
                + EXCLUDED.pt_credits,
            updated_at = now();

    END IF;

    UPDATE public.membership_transactions
    SET tokens_added = v_tokens_added
    WHERE order_id = p_order_id
      AND provider_reference = p_provider_reference;

    INSERT INTO public.notifications (
        recipient_user_id,
        type,
        title,
        message,
        reference_id
    )
    VALUES (
        v_order.member_id,
        'payment_success',
        'Pembayaran berhasil',
        'Pembayaran order BugarHub telah dikonfirmasi.',
        p_order_id
    );

END;
$function$;


-- =====================================================
-- 3. ATUR HAK AKSES FUNGSI
-- =====================================================

REVOKE ALL ON FUNCTION public.create_membership_order(
    text, uuid, uuid, integer, text
) FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.create_membership_order(
    text, uuid, uuid, integer, text
) TO authenticated, service_role;

REVOKE ALL ON FUNCTION public.finalize_membership_order_payment(
    uuid, text, text, numeric, jsonb
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.finalize_membership_order_payment(
    uuid, text, text, numeric, jsonb
) TO service_role;

COMMIT;
