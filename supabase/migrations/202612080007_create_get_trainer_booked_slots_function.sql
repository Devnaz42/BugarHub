
CREATE OR REPLACE FUNCTION public.get_trainer_booked_slots(
    p_trainer_id uuid,
    p_booking_date date
)
RETURNS TABLE (
    start_time time without time zone,
    end_time time without time zone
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

    IF public.current_app_role() IS DISTINCT FROM 'member' THEN
        RAISE EXCEPTION 'Hanya Member yang dapat melihat ketersediaan Trainer.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = auth.uid()
          AND p.role = 'member'
          AND p.status = 'active'
    ) THEN
        RAISE EXCEPTION 'Akun Member tidak aktif.';
    END IF;

    IF p_trainer_id IS NULL OR p_booking_date IS NULL THEN
        RAISE EXCEPTION 'Trainer dan tanggal booking wajib dipilih.';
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

    RETURN QUERY
    SELECT
        b.start_time,
        b.end_time
    FROM public.pt_bookings b
    WHERE b.trainer_id = p_trainer_id
      AND b.booking_date = p_booking_date
      AND b.status IN (
          'confirmed'::public.pt_booking_status,
          'cancellation_requested'::public.pt_booking_status
      )
    ORDER BY b.start_time;
END;
$function$;

REVOKE ALL ON FUNCTION
    public.get_trainer_booked_slots(uuid, date)
FROM PUBLIC;

REVOKE ALL ON FUNCTION
    public.get_trainer_booked_slots(uuid, date)
FROM anon;

GRANT EXECUTE ON FUNCTION
    public.get_trainer_booked_slots(uuid, date)
TO authenticated;
