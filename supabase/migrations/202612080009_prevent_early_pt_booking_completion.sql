
CREATE OR REPLACE FUNCTION public.complete_pt_booking(
    p_booking_id uuid
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_booking public.pt_bookings%rowtype;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Kamu harus login terlebih dahulu.';
    END IF;

    SELECT *
    INTO v_booking
    FROM public.pt_bookings
    WHERE id = p_booking_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Booking Personal Trainer tidak ditemukan.';
    END IF;

    IF NOT public.is_admin()
       AND (
           public.current_app_role() <> 'trainer'
           OR v_booking.trainer_id <> auth.uid()
       ) THEN
        RAISE EXCEPTION
            'Hanya Trainer terkait atau Admin yang dapat menyelesaikan booking.';
    END IF;

    IF v_booking.status <> 'confirmed' THEN
        RAISE EXCEPTION
            'Hanya booking terkonfirmasi yang dapat diselesaikan.';
    END IF;

    -- Sesi hanya boleh diselesaikan setelah waktu akhirnya terlewati.
    IF (
        v_booking.booking_date + v_booking.end_time
    )::timestamp > (now() AT TIME ZONE 'Asia/Makassar') THEN
        RAISE EXCEPTION
            'Sesi belum selesai. Booking hanya dapat diselesaikan setelah waktu sesi berakhir.';
    END IF;

    UPDATE public.pt_bookings
    SET status = 'completed'
    WHERE id = p_booking_id;

END;
$function$;
