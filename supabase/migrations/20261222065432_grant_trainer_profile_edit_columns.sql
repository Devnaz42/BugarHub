-- Allow the authenticated role to update only these profile fields.
-- Row access remains restricted by the existing profiles RLS policies.
GRANT UPDATE (full_name, phone, updated_at) ON public.profiles TO authenticated;
