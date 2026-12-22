-- Expose Personal Training bookings to the Admin schedule only.
CREATE OR REPLACE FUNCTION public.get_admin_pt_schedule()
RETURNS TABLE (
    booking_id uuid,
    member_id uuid,
    member_name text,
    member_email text,
    trainer_id uuid,
    trainer_name text,
    booking_date date,
    start_time time without time zone,
    end_time time without time zone,
    activity text,
    location text,
    booking_status text,
    note text,
    cancellation_reason text,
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

    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Hanya Admin yang dapat melihat semua jadwal Personal Training.';
    END IF;

    RETURN QUERY
    SELECT
        b.id,
        b.member_id,
        member_profile.full_name,
        member_profile.email,
        b.trainer_id,
        trainer_profile.full_name,
        b.booking_date,
        b.start_time,
        b.end_time,
        b.activity,
        b.location,
        b.status::text,
        b.note,
        b.cancellation_reason,
        b.created_at
    FROM public.pt_bookings AS b
    LEFT JOIN public.profiles AS member_profile
        ON member_profile.id = b.member_id
    LEFT JOIN public.profiles AS trainer_profile
        ON trainer_profile.id = b.trainer_id
    ORDER BY b.booking_date, b.start_time;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_admin_pt_schedule()
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_admin_pt_schedule()
TO authenticated;
