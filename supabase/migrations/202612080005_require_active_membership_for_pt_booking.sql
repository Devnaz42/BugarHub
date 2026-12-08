
CREATE OR REPLACE FUNCTION public.create_pt_booking(
    p_trainer_id uuid,
    p_booking_date date,
    p_start_time time without time zone,
    p_end_time time without time zone,
    p_activity text DEFAULT NULL,
    p_location text DEFAULT NULL,
    p_note text DEFAULT NULL
)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_booking_id uuid;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Kamu harus login terlebih dahulu.';
    END IF;

    IF public.current_app_role() <> 'member' THEN
        RAISE EXCEPTION 'Hanya member yang dapat membuat booking Personal Trainer.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = auth.uid()
          AND p.status = 'active'
    ) THEN
        RAISE EXCEPTION 'Akun member tidak aktif.';
    END IF;

    -- Validasi Membership aktif dan masih dalam masa berlaku.
    IF NOT EXISTS (
        SELECT 1
        FROM public.membership_accounts ma
        WHERE ma.member_id = auth.uid()
          AND ma.status = 'active'
          AND ma.started_at IS NOT NULL
          AND ma.started_at <= now()
          AND ma.expires_at IS NOT NULL
          AND ma.expires_at > now()
    ) THEN
        RAISE EXCEPTION
            'Membership aktif diperlukan untuk booking Personal Trainer.';
    END IF;

    IF p_booking_date IS NULL
       OR p_start_time IS NULL
       OR p_end_time IS NULL
       OR p_end_time <= p_start_time THEN
        RAISE EXCEPTION 'Tanggal atau rentang waktu booking tidak valid.';
    END IF;

    IF (p_booking_date + p_start_time)::timestamp
       <= (now() AT TIME ZONE 'Asia/Makassar') THEN
        RAISE EXCEPTION 'Jadwal booking harus berada di waktu mendatang.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.trainer_profiles tp
        JOIN public.profiles p ON p.id = tp.user_id
        WHERE tp.user_id = p_trainer_id
          AND tp.status = 'active'
          AND p.role = 'trainer'
          AND p.status = 'active'
    ) THEN
        RAISE EXCEPTION 'Trainer tidak ditemukan atau sedang tidak aktif.';
    END IF;

    -- Pengurangan kredit secara atomik.
    UPDATE public.member_entitlements me
    SET pt_credits = me.pt_credits - 1
    WHERE me.member_id = auth.uid()
      AND me.pt_credits > 0;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Token Personal Trainer tidak mencukupi.';
    END IF;

    -- Simpan booking.
    INSERT INTO public.pt_bookings (
        member_id,
        trainer_id,
        booking_date,
        start_time,
        end_time,
        activity,
        location,
        note,
        status,
        pt_credit_charged
    )
    VALUES (
        auth.uid(),
        p_trainer_id,
        p_booking_date,
        p_start_time,
        p_end_time,
        p_activity,
        p_location,
        p_note,
        'confirmed',
        true
    )
    RETURNING id INTO v_booking_id;

    RETURN v_booking_id;
END;
$function$;
