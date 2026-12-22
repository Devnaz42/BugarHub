-- Let admins update trainer account details without granting access to member rows.
CREATE POLICY "profiles_update_admin_trainers"
ON public.profiles
FOR UPDATE
TO authenticated
USING (public.is_admin() AND role = 'trainer')
WITH CHECK (public.is_admin() AND role = 'trainer');
