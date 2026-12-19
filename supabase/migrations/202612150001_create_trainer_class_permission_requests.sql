BEGIN;

CREATE TABLE IF NOT EXISTS public.trainer_class_permission_requests (
    id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
    trainer_id uuid NOT NULL
        REFERENCES auth.users(id) ON DELETE CASCADE,
    class_type text NOT NULL
        CHECK (char_length(btrim(class_type)) BETWEEN 1 AND 100),
    status text NOT NULL DEFAULT 'pending'
        CHECK (status IN ('pending', 'approved', 'rejected')),
    requested_at timestamptz NOT NULL DEFAULT now(),
    reviewed_at timestamptz,
    reviewed_by uuid
        REFERENCES auth.users(id) ON DELETE SET NULL,
    created_at timestamptz NOT NULL DEFAULT now(),
    updated_at timestamptz NOT NULL DEFAULT now()
);

-- Satu Trainer hanya boleh punya satu permintaan pending per jenis kelas.
CREATE UNIQUE INDEX IF NOT EXISTS trainer_class_permission_requests_one_pending_idx
    ON public.trainer_class_permission_requests (trainer_id, lower(class_type))
    WHERE status = 'pending';

CREATE INDEX IF NOT EXISTS trainer_class_permission_requests_trainer_idx
    ON public.trainer_class_permission_requests (trainer_id, requested_at DESC);

CREATE INDEX IF NOT EXISTS trainer_class_permission_requests_status_idx
    ON public.trainer_class_permission_requests (status, requested_at DESC);

ALTER TABLE public.trainer_class_permission_requests ENABLE ROW LEVEL SECURITY;

-- Trainer melihat permintaannya sendiri.
DROP POLICY IF EXISTS trainer_class_permission_requests_select_own
    ON public.trainer_class_permission_requests;
CREATE POLICY trainer_class_permission_requests_select_own
    ON public.trainer_class_permission_requests
    FOR SELECT
    TO authenticated
    USING (trainer_id = auth.uid());

-- Trainer aktif membuat permintaan pending untuk dirinya sendiri,
-- hanya untuk jenis kelas yang belum diizinkan.
DROP POLICY IF EXISTS trainer_class_permission_requests_insert_own
    ON public.trainer_class_permission_requests;
CREATE POLICY trainer_class_permission_requests_insert_own
    ON public.trainer_class_permission_requests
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
              AND NOT (
                  trainer_class_permission_requests.class_type = ANY (COALESCE(tp.permitted_class_types, ARRAY[]::text[]))
              )
        )
    );

-- Admin melihat semua permintaan.
DROP POLICY IF EXISTS trainer_class_permission_requests_select_admin
    ON public.trainer_class_permission_requests;
CREATE POLICY trainer_class_permission_requests_select_admin
    ON public.trainer_class_permission_requests
    FOR SELECT
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.profiles p
            WHERE p.id = auth.uid()
              AND p.role = 'admin'
        )
    );

-- Admin dapat memperbarui status permintaan.
-- Persetujuan sebaiknya lewat RPC di bawah agar izin ikut diberikan secara atomik.
DROP POLICY IF EXISTS trainer_class_permission_requests_update_admin
    ON public.trainer_class_permission_requests;
CREATE POLICY trainer_class_permission_requests_update_admin
    ON public.trainer_class_permission_requests
    FOR UPDATE
    TO authenticated
    USING (
        EXISTS (
            SELECT 1
            FROM public.profiles p
            WHERE p.id = auth.uid()
              AND p.role = 'admin'
        )
    )
    WITH CHECK (
        EXISTS (
            SELECT 1
            FROM public.profiles p
            WHERE p.id = auth.uid()
              AND p.role = 'admin'
        )
    );

REVOKE ALL ON public.trainer_class_permission_requests FROM anon;
REVOKE ALL ON public.trainer_class_permission_requests FROM authenticated;
GRANT SELECT ON public.trainer_class_permission_requests TO authenticated;
GRANT INSERT (trainer_id, class_type) ON public.trainer_class_permission_requests TO authenticated;
GRANT UPDATE (status, reviewed_at, reviewed_by, updated_at)
    ON public.trainer_class_permission_requests TO authenticated;

-- Admin menyetujui/menolak permintaan.
-- Jika disetujui, jenis kelas ditambahkan ke trainer_profiles.permitted_class_types
-- dalam transaksi yang sama.
CREATE OR REPLACE FUNCTION public.resolve_trainer_class_permission_request(
    p_request_id uuid,
    p_decision text
)
RETURNS public.trainer_class_permission_requests
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
    v_request public.trainer_class_permission_requests;
BEGIN
    IF auth.uid() IS NULL THEN
        RAISE EXCEPTION 'Kamu harus login terlebih dahulu.';
    END IF;

    IF NOT EXISTS (
        SELECT 1
        FROM public.profiles p
        WHERE p.id = auth.uid()
          AND p.role = 'admin'
    ) THEN
        RAISE EXCEPTION 'Hanya Admin yang dapat memproses permintaan izin kelas.';
    END IF;

    IF p_decision IS NULL OR p_decision NOT IN ('approved', 'rejected') THEN
        RAISE EXCEPTION 'Keputusan tidak valid.';
    END IF;

    SELECT *
    INTO v_request
    FROM public.trainer_class_permission_requests r
    WHERE r.id = p_request_id
    FOR UPDATE;

    IF NOT FOUND THEN
        RAISE EXCEPTION 'Permintaan izin kelas tidak ditemukan.';
    END IF;

    IF v_request.status <> 'pending' THEN
        RAISE EXCEPTION 'Permintaan sudah diproses.';
    END IF;

    IF p_decision = 'approved' THEN
        UPDATE public.trainer_profiles tp
        SET permitted_class_types = CASE
                WHEN v_request.class_type = ANY (COALESCE(tp.permitted_class_types, ARRAY[]::text[]))
                    THEN tp.permitted_class_types
                ELSE array_append(
                    COALESCE(tp.permitted_class_types, ARRAY[]::text[]),
                    v_request.class_type
                )
            END
        WHERE tp.user_id = v_request.trainer_id;

        IF NOT FOUND THEN
            RAISE EXCEPTION 'Profil Trainer tidak ditemukan.';
        END IF;
    END IF;

    UPDATE public.trainer_class_permission_requests r
    SET status = p_decision,
        reviewed_at = now(),
        reviewed_by = auth.uid(),
        updated_at = now()
    WHERE r.id = p_request_id
    RETURNING * INTO v_request;

    RETURN v_request;
END;
$function$;

REVOKE ALL ON FUNCTION public.resolve_trainer_class_permission_request(uuid, text)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.resolve_trainer_class_permission_request(uuid, text)
TO authenticated;

COMMIT;
