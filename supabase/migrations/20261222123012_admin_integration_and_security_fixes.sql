-- 1. Publish classes, class_reservations, and pt_bookings to supabase_realtime
DO $$
DECLARE
  v_table text;
BEGIN
  FOREACH v_table IN ARRAY ARRAY['classes', 'class_reservations', 'pt_bookings']
  LOOP
    IF NOT EXISTS (
      SELECT 1
      FROM pg_publication_tables
      WHERE pubname = 'supabase_realtime'
        AND schemaname = 'public'
        AND tablename = v_table
    ) THEN
      EXECUTE format('ALTER PUBLICATION supabase_realtime ADD TABLE public.%I', v_table);
    END IF;
  END LOOP;
END;
$$;

-- 2. Safe authenticated RPC to resolve trainer display names (including inactive trainers for historical schedules)
CREATE OR REPLACE FUNCTION public.get_trainer_names(p_trainer_ids uuid[] DEFAULT NULL)
RETURNS TABLE(user_id uuid, full_name text)
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = ''
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Kamu harus login terlebih dahulu.';
  END IF;

  RETURN QUERY
  SELECT p.id AS user_id, p.full_name
  FROM public.profiles p
  WHERE p.role = 'trainer'
    AND (p_trainer_ids IS NULL OR p.id = ANY(p_trainer_ids))
  ORDER BY p.full_name;
END;
$$;

REVOKE ALL ON FUNCTION public.get_trainer_names(uuid[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.get_trainer_names(uuid[]) TO authenticated;

-- 3. Switch trainer_directory view to security_invoker (resolves security_definer_view ERROR)
ALTER VIEW public.trainer_directory SET (security_invoker = true);

-- 4. Remove legacy 8-arg SECURITY DEFINER overload of admin_update_trainer_profile
--    and unify into a single SECURITY INVOKER function with optional p_permitted_class_types
DROP FUNCTION IF EXISTS public.admin_update_trainer_profile(uuid, text, text, text, text, text, text[], integer);
DROP FUNCTION IF EXISTS public.admin_update_trainer_profile(uuid, text, text, text, integer, text[]);

CREATE OR REPLACE FUNCTION public.admin_update_trainer_profile(
  p_user_id uuid,
  p_full_name text,
  p_phone text,
  p_bio text,
  p_experience_years integer,
  p_specializations text[],
  p_permitted_class_types text[] DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = ''
AS $$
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
    SELECT 1
    FROM public.profiles p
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
      permitted_class_types = CASE
        WHEN p_permitted_class_types IS NULL THEN permitted_class_types
        ELSE ARRAY(
          SELECT DISTINCT btrim(v)
          FROM unnest(p_permitted_class_types) AS v
          WHERE btrim(v) <> ''
          ORDER BY btrim(v)
        )
      END,
      updated_at = now()
  WHERE user_id = p_user_id;
END;
$$;

REVOKE ALL ON FUNCTION public.admin_update_trainer_profile(uuid, text, text, text, integer, text[], text[]) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_update_trainer_profile(uuid, text, text, text, integer, text[], text[]) TO authenticated;

-- 5. Restrict anon/PUBLIC execute on SECURITY DEFINER helper and trigger functions
REVOKE ALL ON FUNCTION public.handle_new_user() FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.rls_auto_enable() FROM PUBLIC, anon, authenticated;
REVOKE EXECUTE ON FUNCTION public.is_admin() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.is_admin() TO authenticated;
REVOKE EXECUTE ON FUNCTION public.current_app_role() FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.current_app_role() TO authenticated;
