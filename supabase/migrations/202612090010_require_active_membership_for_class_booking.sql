
-- Migration 010
-- Require active membership before booking a regular class.

CREATE OR REPLACE FUNCTION public.book_class(p_class_id uuid)
RETURNS uuid
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path TO ''
AS $function$
DECLARE
  v_trainer_id uuid;
  v_reservation_id uuid;
BEGIN
  -- Pastikan pengguna sudah login.
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Kamu harus login terlebih dahulu.';
  END IF;

  -- Hanya Member yang boleh mendaftar kelas.
  IF public.current_app_role() <> 'member' THEN
    RAISE EXCEPTION 'Hanya member yang dapat mendaftar kelas.';
  END IF;

  -- Pastikan akun Member aktif.
  IF NOT EXISTS (
    SELECT 1
    FROM public.profiles p
    WHERE p.id = auth.uid()
      AND p.status = 'active'
  ) THEN
    RAISE EXCEPTION 'Akun member tidak aktif.';
  END IF;

  -- Pastikan Member memiliki Membership aktif
  -- yang belum dimulai atau belum kedaluwarsa.
  IF NOT EXISTS (
    SELECT 1
    FROM public.membership_accounts ma
    WHERE ma.member_id = auth.uid()
      AND ma.status = 'active'
      AND ma.started_at IS NOT NULL
      AND ma.started_at <= now()
      AND ma.expires_at IS NOT NULL
      AND ma.expires_at > now()
  ) THEN
    RAISE EXCEPTION
      'Membership aktif diperlukan untuk melakukan reservasi kelas.';
  END IF;

  -- Ambil dan kunci kelas yang akan dipesan.
  SELECT c.trainer_id
    INTO v_trainer_id
  FROM public.classes c
  WHERE c.id = p_class_id
    AND c.status = 'published'
    AND (c.class_date + c.start_time)::timestamp
        > (now() AT TIME ZONE 'Asia/Makassar')
  FOR UPDATE;

  IF NOT FOUND THEN
    RAISE EXCEPTION
      'Kelas tidak ditemukan atau belum dipublikasikan.';
  END IF;

  -- Validasi dan tambah jumlah peserta secara atomik.
  UPDATE public.classes c
     SET enrolled_count = c.enrolled_count + 1
   WHERE c.id = p_class_id
     AND c.status = 'published'
     AND c.enrolled_count < c.capacity;

  IF NOT FOUND THEN
    RAISE EXCEPTION 'Kapasitas kelas sudah penuh.';
  END IF;

  -- Simpan reservasi Member.
  INSERT INTO public.class_reservations (
    class_id,
    member_id,
    trainer_id
  )
  VALUES (
    p_class_id,
    auth.uid(),
    v_trainer_id
  )
  RETURNING id INTO v_reservation_id;

  RETURN v_reservation_id;
END;
$function$;

-- Pertahankan akses RPC hanya untuk pengguna terautentikasi.
REVOKE ALL ON FUNCTION public.book_class(uuid)
FROM PUBLIC, anon;

GRANT EXECUTE ON FUNCTION public.book_class(uuid)
TO authenticated;
