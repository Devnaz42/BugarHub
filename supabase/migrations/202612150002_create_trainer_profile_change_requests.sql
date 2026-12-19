BEGIN;

CREATE TABLE IF NOT EXISTS public.trainer_profile_change_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trainer_id uuid NOT NULL
        REFERENCES auth.users(id) ON DELETE CASCADE,
    current_profile jsonb NOT NULL DEFAULT '{}'::jsonb
        CHECK (jsonb_typeof(current_profile) = 'object'),
    proposed_profile jsonb NOT NULL
        CHECK (
            jsonb_typeof(proposed_profile) = 'object'
            AND octet_length(proposed_profile::text) <= 1048576
            AND char_length(btrim(COALESCE(proposed_profile->>'name', ''))) BETWEEN 1 AND 80
            AND char_length(btrim(COALESCE(proposed_profile->>'email', ''))) BETWEEN 1 AND 254
            AND char_length(COALESCE(proposed_profile->>'phone', '')) <= 32
            AND char_length(COALESCE(proposed_profile->>'bio', '')) <= 2000
        ),
    status text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected', 'superseded')),
    resolution_note text,
    requested_at timestamptz NOT NULL DEFAULT now(),
    reviewed_at timestamptz,
    reviewed_by uuid
        REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Satu Trainer hanya boleh punya satu permintaan pending.
CREATE UNIQUE INDEX IF NOT EXISTS trainer_profile_change_requests_one_pending_idx
    ON public.trainer_profile_change_requests (trainer_id)
    WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS trainer_profile_change_requests_trainer_idx
    ON public.trainer_profile_change_requests (trainer_id, requested_at DESC);

CREATE INDEX IF NOT EXISTS trainer_profile_change_requests_status_idx
    ON public.trainer_profile_change_requests (status, requested_at DESC);

-- Permintaan baru otomatis menggantikan (supersede) permintaan pending sebelumnya.
CREATE OR REPLACE FUNCTION public.supersede_previous_trainer_profile_change_requests()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
BEGIN
    UPDATE public.trainer_profile_change_requests r
    SET status = 'superseded',
        reviewed_at = now(),
        updated_at = now(),
        resolution_note = 'Digantikan oleh permintaan baru.'
    WHERE r.trainer_id = NEW.trainer_id
      AND r.status = 'pending';

    RETURN NEW;
END;
$function$;

REVOKE ALL ON FUNCTION public.supersede_previous_trainer_profile_change_requests()
FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS trainer_profile_change_requests_supersede_pending
    ON public.trainer_profile_change_requests;
CREATE TRIGGER trainer_profile_change_requests_supersede_pending
    BEFORE INSERT ON public.trainer_profile_change_requests
    FOR EACH ROW
    EXECUTE FUNCTION public.supersede_previous_trainer_profile_change_requests();

ALTER TABLE public.trainer_profile_change_requests ENABLE ROW LEVEL SECURITY;

-- Trainer melihat permintaannya sendiri.
DROP POLICY IF EXISTS trainer_profile_change_requests_select_own
    ON public.trainer_profile_change_requests;
CREATE POLICY trainer_profile_change_requests_select_own
    ON public.trainer_profile_change_requests
    FOR SELECT
    TO authenticated
    USING (trainer_id = auth.uid());

-- Trainer aktif membuat permintaan pending untuk dirinya sendiri.
DROP POLICY IF EXISTS trainer_profile_change_requests_insert_own
    ON public.trainer_profile_change_requests;
CREATE POLICY trainer_profile_change_requests_insert_own
    ON public.trainer_profile_change_requests
    FOR INSERT
    TO authenticated
    WITH CHECK (
        trainer_id = auth.uid()
        AND status = 'pending'
        AND reviewed_at IS NULL
        AND reviewed_by IS NULL
        AND EXISTS (
            SELECT 1
            FROM public.trainer_profiles tp
            WHERE tp.user_id = auth.uid()
              AND tp.status = 'active'
        )
    );

-- Admin melihat semua permintaan.
DROP POLICY IF EXISTS trainer_profile_change_requests_select_admin
    ON public.trainer_profile_change_requests;
CREATE POLICY trainer_profile_change_requests_select_admin
    ON public.trainer_profile_change_requests
    FOR SELECT
    TO authenticated
    USING (public.is_admin());

REVOKE ALL ON public.trainer_profile_change_requests FROM anon;
REVOKE ALL ON public.trainer_profile_change_requests FROM authenticated;
GRANT SELECT ON public.trainer_profile_change_requests TO authenticated;
GRANT INSERT (trainer_id, current_profile, proposed_profile)
    ON public.trainer_profile_change_requests TO authenticated;

-- Admin menyetujui/menolak permintaan.
-- Jika disetujui, field yang diajukan ditulis ke profiles dan trainer_profiles
-- dalam transaksi yang sama.
CREATE OR REPLACE FUNCTION public.resolve_trainer_profile_change_request(
    p_request_id uuid,
    p_decision text
)
RETURNS public.trainer_profile_change_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_request public.trainer_profile_change_requests;
    v_name text;
    v_email text;
    v_phone text;
    v_bio text;
    v_avatar text;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Kamu harus login terlebih dahulu.';
    END IF;

    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Hanya Admin yang dapat memproses permintaan perubahan profil.';
    END IF;

    IF p_decision IS NULL OR p_decision NOT IN ('approved', 'rejected') THEN
        RAISE EXCEPTION 'Keputusan tidak valid.';
    END IF;

    SELECT *
    INTO v_request
    FROM public.trainer_profile_change_requests r
    WHERE r.id = p_request_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Permintaan perubahan profil tidak ditemukan.';
    END IF;

    IF v_request.status <> 'pending' THEN
        RAISE EXCEPTION 'Permintaan sudah diproses.';
    END IF;

    IF p_decision = 'approved' THEN
        v_name := btrim(COALESCE(v_request.proposed_profile->>'name', ''));
        v_email := btrim(COALESCE(v_request.proposed_profile->>'email', ''));
        v_phone := btrim(COALESCE(v_request.proposed_profile->>'phone', ''));
        v_bio := btrim(COALESCE(v_request.proposed_profile->>'bio', ''));
        v_avatar := COALESCE(v_request.proposed_profile->>'avatar', '');

        UPDATE public.profiles p
        SET full_name = v_name,
            email = v_email,
            phone = NULLIF(v_phone, '')
        WHERE p.id = v_request.trainer_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Profil pengguna Trainer tidak ditemukan.';
        END IF;

        -- Foto kosong berarti "tidak diubah".
        UPDATE public.trainer_profiles tp
        SET bio = NULLIF(v_bio, ''),
            avatar_url = CASE WHEN v_avatar <> '' THEN v_avatar ELSE tp.avatar_url END
        WHERE tp.user_id = v_request.trainer_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Profil Trainer tidak ditemukan.';
        END IF;
    END IF;

    UPDATE public.trainer_profile_change_requests r
    SET status = p_decision,
        reviewed_at = now(),
        reviewed_by = auth.uid(),
        updated_at = now()
    WHERE r.id = p_request_id
    RETURNING * INTO v_request;

    RETURN v_request;
END;
$function$;

REVOKE ALL ON FUNCTION public.resolve_trainer_profile_change_request(uuid, text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.resolve_trainer_profile_change_request(uuid, text)
TO authenticated;

-- Admin mengubah profil Trainer secara langsung (halaman Kelola Trainer).
-- Permintaan pending milik Trainer tersebut otomatis ditandai superseded.
CREATE OR REPLACE FUNCTION public.admin_update_trainer_profile(
    p_trainer_id uuid,
    p_full_name text,
    p_email text,
    p_phone text,
    p_bio text,
    p_avatar text,
    p_specializations text[],
    p_experience_years integer
)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_name text := btrim(COALESCE(p_full_name, ''));
    v_email text := btrim(COALESCE(p_email, ''));
    v_phone text := btrim(COALESCE(p_phone, ''));
    v_bio text := btrim(COALESCE(p_bio, ''));
    v_avatar text := COALESCE(p_avatar, '');
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Kamu harus login terlebih dahulu.';
    END IF;

    IF NOT public.is_admin() THEN
        RAISE EXCEPTION 'Hanya Admin yang dapat mengubah profil Trainer.';
    END IF;

    IF char_length(v_name) NOT BETWEEN 1 AND 80 THEN
        RAISE EXCEPTION 'Nama Trainer wajib diisi (maksimal 80 karakter).';
    END IF;

    IF char_length(v_email) NOT BETWEEN 1 AND 254 THEN
        RAISE EXCEPTION 'Email Trainer wajib diisi.';
    END IF;

    IF char_length(v_phone) > 32 OR char_length(v_bio) > 2000
       OR octet_length(v_avatar) > 1048576 THEN
        RAISE EXCEPTION 'Data profil Trainer terlalu panjang.';
    END IF;

    UPDATE public.profiles p
    SET full_name = v_name,
        email = v_email,
        phone = NULLIF(v_phone, '')
    WHERE p.id = p_trainer_id
      AND p.role = 'trainer';

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Profil pengguna Trainer tidak ditemukan.';
    END IF;

    UPDATE public.trainer_profiles tp
    SET bio = NULLIF(v_bio, ''),
        avatar_url = CASE WHEN v_avatar <> '' THEN v_avatar ELSE tp.avatar_url END,
        specializations = COALESCE(p_specializations, tp.specializations),
        experience_years = COALESCE(p_experience_years, tp.experience_years)
    WHERE tp.user_id = p_trainer_id;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Profil Trainer tidak ditemukan.';
    END IF;

    UPDATE public.trainer_profile_change_requests r
    SET status = 'superseded',
        reviewed_at = now(),
        reviewed_by = auth.uid(),
        updated_at = now(),
        resolution_note = 'Profil diperbarui langsung oleh Admin.'
    WHERE r.trainer_id = p_trainer_id
      AND r.status = 'pending';
END;
$function$;

REVOKE ALL ON FUNCTION public.admin_update_trainer_profile(uuid, text, text, text, text, text, text[], integer)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.admin_update_trainer_profile(uuid, text, text, text, text, text, text[], integer)
TO authenticated;

-- Realtime: izinkan langganan perubahan tabel (RLS tetap berlaku).
DO $realtime$
BEGIN
    IF EXISTS (SELECT 1 FROM pg_publication WHERE pubname = 'supabase_realtime')
       AND NOT EXISTS (
            SELECT 1
            FROM pg_publication_tables
            WHERE pubname = 'supabase_realtime'
              AND schemaname = 'public'
              AND tablename = 'trainer_profile_change_requests'
       ) THEN
        ALTER PUBLICATION supabase_realtime ADD TABLE public.trainer_profile_change_requests;
    END IF;
END
$realtime$;

COMMIT;
