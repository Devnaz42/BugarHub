-- Keep profile and trainer detail edits in one transaction using the caller's RLS access.
CREATE OR REPLACE FUNCTION public.admin_update_trainer_profile(
    p_user_id uuid,
    p_full_name text,
    p_phone text,
    p_bio text,
    p_experience_years integer,
    p_specializations text[]
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $function$
BEGIN
    IF auth.uid() IS NULL OR NOT public.is_admin() THEN
        RAISE EXCEPTION 'Hanya Admin yang dapat mengubah profil Trainer.';
    END IF;
    IF p_full_name IS NULL OR length(btrim(p_full_name)) = 0 THEN
        RAISE EXCEPTION 'Nama Trainer wajib diisi.';
    END IF;
    IF p_experience_years IS NULL OR p_experience_years < 0 OR p_experience_years > 60 THEN
        RAISE EXCEPTION 'Pengalaman Trainer harus berada pada rentang 0 sampai 60 tahun.';
    END IF;
    IF NOT EXISTS (
        SELECT 1 FROM public.profiles p
        JOIN public.trainer_profiles tp ON tp.user_id = p.id
        WHERE p.id = p_user_id AND p.role = 'trainer'
    ) THEN
        RAISE EXCEPTION 'Profil Trainer tidak ditemukan.';
    END IF;

    UPDATE public.profiles
    SET full_name = btrim(p_full_name),
        phone = NULLIF(btrim(COALESCE(p_phone, '')), ''),
        updated_at = now()
    WHERE id = p_user_id AND role = 'trainer';

    UPDATE public.trainer_profiles
    SET bio = NULLIF(btrim(COALESCE(p_bio, '')), ''),
        experience_years = p_experience_years,
        specializations = COALESCE(p_specializations, ARRAY[]::text[]),
        updated_at = now()
    WHERE user_id = p_user_id;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_update_trainer_profile(uuid, text, text, text, integer, text[])
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_update_trainer_profile(uuid, text, text, text, integer, text[])
TO authenticated;
