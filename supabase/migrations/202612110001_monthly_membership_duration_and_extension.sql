BEGIN;

-- =====================================================
-- Hitung masa aktif membership per bulan kalender
-- dan perpanjang dari tanggal kedaluwarsa aktif terakhir.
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
    v_existing_expires_at timestamptz;
    v_base_time timestamptz;
    v_duration interval;
    v_new_expires_at timestamptz;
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

            -- Jika member masih memiliki membership aktif, lanjutkan dari tanggal berakhirnya.
            SELECT MAX(ma.expires_at)
            INTO v_existing_expires_at
            FROM public.membership_accounts ma
            WHERE ma.member_id = v_order.member_id
              AND ma.status = 'active'
              AND ma.expires_at > now();

            v_base_time := GREATEST(now(), COALESCE(v_existing_expires_at, now()));

            -- Paket bulanan (kelipatan 30 hari) dihitung per bulan kalender, bukan per hari.
            IF v_item.benefit_days % 30 = 0 THEN
                v_duration := make_interval(
                    months => (v_item.benefit_days / 30) * GREATEST(1, COALESCE(v_item.quantity, 1))
                );
            ELSE
                v_duration := make_interval(
                    days => v_item.benefit_days * GREATEST(1, COALESCE(v_item.quantity, 1))
                );
            END IF;

            v_new_expires_at := (
                (v_base_time AT TIME ZONE 'Asia/Makassar') + v_duration
            ) AT TIME ZONE 'Asia/Makassar';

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
                v_new_expires_at,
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

REVOKE ALL ON FUNCTION public.finalize_membership_order_payment(
    uuid, text, text, numeric, jsonb
) FROM PUBLIC, anon, authenticated;

GRANT EXECUTE ON FUNCTION public.finalize_membership_order_payment(
    uuid, text, text, numeric, jsonb
) TO service_role;

COMMIT;
