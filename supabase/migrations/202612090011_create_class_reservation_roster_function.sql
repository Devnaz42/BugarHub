
-- Migration 011
-- Secure class participant roster for Admin and Trainer.

CREATE OR REPLACE FUNCTION public.get_class_reservation_roster(
    p_class_id uuid
)
RETURNS TABLE (
    reservation_id uuid,
    member_id uuid,
    member_name text,
    member_email text,
    joined_at timestamptz
)
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Kamu harus login terlebih dahulu.';
    END IF;

    IF NOT public.is_admin()
       AND public.current_app_role() <> 'trainer' THEN
        RAISE EXCEPTION 'Hanya Admin dan Trainer yang dapat melihat peserta kelas.';
    END IF;

    -- Trainer hanya boleh melihat kelas miliknya.
    IF NOT public.is_admin() AND NOT EXISTS (
        SELECT 1
        FROM public.classes c
        WHERE c.id = p_class_id
          AND c.trainer_id = auth.uid()
    ) THEN
        RAISE EXCEPTION 'Kamu tidak memiliki akses ke daftar peserta kelas ini.';
    END IF;

    RETURN QUERY
    SELECT
        cr.id,
        cr.member_id,
        p.full_name,
        p.email,
        cr.joined_at
    FROM public.class_reservations cr
    JOIN public.profiles p
      ON p.id = cr.member_id
    WHERE cr.class_id = p_class_id
      AND cr.status = 'joined'
    ORDER BY cr.joined_at ASC;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_class_reservation_roster(uuid)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.get_class_reservation_roster(uuid)
TO authenticated;
