BEGIN;

CREATE TABLE IF NOT EXISTS public.trainer_admin_requests (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  trainer_id uuid NOT NULL REFERENCES public.profiles(id) ON DELETE CASCADE,
  request_type text NOT NULL CHECK (request_type IN ('class_permission', 'profile_change')),
  category text,
  payload jsonb NOT NULL DEFAULT '{}'::jsonb,
  status text NOT NULL DEFAULT 'pending' CHECK (status IN ('pending', 'approved', 'rejected')),
  requested_at timestamptz NOT NULL DEFAULT now(),
  reviewed_at timestamptz,
  reviewed_by uuid REFERENCES public.profiles(id) ON DELETE SET NULL,
  resolution_note text,
  CONSTRAINT trainer_admin_requests_category_check CHECK (
    (request_type = 'class_permission' AND category IS NOT NULL AND length(btrim(category)) > 0)
    OR (request_type = 'profile_change' AND category IS NULL)
  )
);

CREATE INDEX IF NOT EXISTS trainer_admin_requests_pending_admin_idx
  ON public.trainer_admin_requests (requested_at DESC)
  WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS trainer_admin_requests_trainer_history_idx
  ON public.trainer_admin_requests (trainer_id, requested_at DESC);

CREATE UNIQUE INDEX IF NOT EXISTS trainer_admin_requests_one_pending_profile_idx
  ON public.trainer_admin_requests (trainer_id)
  WHERE status = 'pending' AND request_type = 'profile_change';

CREATE UNIQUE INDEX IF NOT EXISTS trainer_admin_requests_one_pending_permission_idx
  ON public.trainer_admin_requests (trainer_id, lower(category))
  WHERE status = 'pending' AND request_type = 'class_permission';

ALTER TABLE public.trainer_admin_requests ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS trainer_admin_requests_select_own_or_admin ON public.trainer_admin_requests;
CREATE POLICY trainer_admin_requests_select_own_or_admin
  ON public.trainer_admin_requests
  FOR SELECT TO authenticated
  USING (trainer_id = (SELECT auth.uid()) OR public.is_admin());

DROP POLICY IF EXISTS trainer_admin_requests_insert_own_trainer ON public.trainer_admin_requests;
CREATE POLICY trainer_admin_requests_insert_own_trainer
  ON public.trainer_admin_requests
  FOR INSERT TO authenticated
  WITH CHECK (
    trainer_id = (SELECT auth.uid())
    AND public.current_app_role() = 'trainer'
    AND status = 'pending'
  );

GRANT SELECT, INSERT ON public.trainer_admin_requests TO authenticated;
GRANT UPDATE (status, reviewed_at, reviewed_by, resolution_note) ON public.trainer_admin_requests TO authenticated;
GRANT UPDATE (permitted_class_types, updated_at) ON public.trainer_profiles TO authenticated;

DROP POLICY IF EXISTS trainer_admin_requests_update_admin ON public.trainer_admin_requests;
CREATE POLICY trainer_admin_requests_update_admin
  ON public.trainer_admin_requests
  FOR UPDATE TO authenticated
  USING (public.is_admin())
  WITH CHECK (public.is_admin());

CREATE OR REPLACE FUNCTION public.admin_resolve_trainer_request(
  p_request_id uuid,
  p_decision text,
  p_note text DEFAULT NULL
)
RETURNS void
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path TO ''
AS $function$
DECLARE
  v_request public.trainer_admin_requests%rowtype;
BEGIN
  IF auth.uid() IS NULL OR NOT public.is_admin() THEN
    RAISE EXCEPTION 'Hanya Admin yang dapat memproses permintaan Trainer.';
  END IF;
  IF p_decision NOT IN ('approved', 'rejected') THEN
    RAISE EXCEPTION 'Keputusan permintaan tidak valid.';
  END IF;

  SELECT * INTO v_request
  FROM public.trainer_admin_requests
  WHERE id = p_request_id AND status = 'pending'
  FOR UPDATE;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Permintaan sudah diproses atau tidak ditemukan.';
  END IF;

  IF p_decision = 'approved' AND v_request.request_type = 'class_permission' THEN
    UPDATE public.trainer_profiles
    SET permitted_class_types = ARRAY(
      SELECT DISTINCT btrim(allowed.value)
      FROM unnest(COALESCE(permitted_class_types, ARRAY[]::text[]) || ARRAY[btrim(v_request.category)]) AS allowed(value)
      WHERE btrim(allowed.value) <> ''
      ORDER BY btrim(allowed.value)
    ),
    updated_at = now()
    WHERE user_id = v_request.trainer_id;
    IF NOT FOUND THEN
      RAISE EXCEPTION 'Profil Trainer tidak ditemukan.';
    END IF;
  END IF;

  UPDATE public.trainer_admin_requests
  SET status = p_decision,
      reviewed_at = now(),
      reviewed_by = auth.uid(),
      resolution_note = NULLIF(btrim(COALESCE(p_note, '')), '')
  WHERE id = v_request.id;
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_resolve_trainer_request(uuid, text, text) FROM PUBLIC, anon;
GRANT EXECUTE ON FUNCTION public.admin_resolve_trainer_request(uuid, text, text) TO authenticated;

COMMIT;
