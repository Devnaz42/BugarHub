-- Allow authenticated callers to update only trainer detail fields used by the admin RPC.
-- Existing trainer_profiles RLS policies restrict which rows are writable.
GRANT UPDATE (bio, experience_years, specializations, updated_at) ON public.trainer_profiles TO authenticated;
