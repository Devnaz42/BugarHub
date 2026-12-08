CREATE OR REPLACE FUNCTION public.get_trainer_pt_bookings()
RETURNS TABLE (
    booking_id uuid,
    member_name text,
    trainer_id uuid,
    booking_date date,
    start_time time without time zone,
    end_time time without time zone,
    activity text,
    location text,
    booking_status public.pt_booking_status,
    note text,
    cancellation_reason text,
    previous_status public.pt_booking_status,
    pt_credit_charged boolean,
    refund_processed boolean,
    created_at timestamptz
)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Kamu harus login terlebih dahulu.';
    END IF;

    IF public.current_app_role() IS DISTINCT FROM 'trainer' THEN
        RAISE EXCEPTION 'Hanya Trainer yang dapat melihat booking miliknya.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.profiles p
        JOIN public.trainer_profiles tp
            ON tp.user_id = p.id
        WHERE p.id = auth.uid()
          AND p.role = 'trainer'
          AND p.status = 'active'
          AND tp.status = 'active'
    ) THEN
        RAISE EXCEPTION 'Akun atau profil Trainer tidak aktif.';
    END IF;

    RETURN QUERY
    SELECT
        b.id,
        p.full_name,
        b.trainer_id,
        b.booking_date,
        b.start_time,
        b.end_time,
        b.activity,
        b.location,
        b.status,
        b.note,
        b.cancellation_reason,
        b.previous_status,
        b.pt_credit_charged,
        b.refund_processed,
        b.created_at
    FROM public.pt_bookings b
    INNER JOIN public.profiles p
        ON p.id = b.member_id
    WHERE b.trainer_id = auth.uid()
    ORDER BY b.booking_date, b.start_time;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_trainer_pt_bookings()
FROM PUBLIC;

REVOKE ALL ON FUNCTION public.get_trainer_pt_bookings()
FROM anon;

GRANT EXECUTE ON FUNCTION public.get_trainer_pt_bookings()
TO authenticated;