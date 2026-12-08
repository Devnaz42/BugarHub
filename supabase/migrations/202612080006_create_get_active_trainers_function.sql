CREATE OR REPLACE FUNCTION public.get_active_trainers()
RETURNS TABLE (
    trainer_id uuid,
    full_name text,
    avatar_url text,
    bio text,
    experience_years integer,
    specializations text[],
    rating numeric,
    permitted_class_types text[]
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
        RAISE EXCEPTION 'Hanya Member yang dapat mengambil daftar Trainer.';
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

    RETURN QUERY
    SELECT
        p.id,
        p.full_name,
        COALESCE(tp.avatar_url, p.avatar_url),
        tp.bio,
        tp.experience_years,
        tp.specializations,
        tp.rating,
        tp.permitted_class_types
    FROM public.profiles p
    INNER JOIN public.trainer_profiles tp
        ON tp.user_id = p.id
    WHERE p.role = 'trainer'
      AND p.status = 'active'
      AND tp.status = 'active'
    ORDER BY p.full_name;
END;
$function$;

REVOKE ALL ON FUNCTION public.get_active_trainers()
FROM PUBLIC;

REVOKE ALL ON FUNCTION public.get_active_trainers()
FROM anon;

GRANT EXECUTE ON FUNCTION public.get_active_trainers()
TO authenticated;