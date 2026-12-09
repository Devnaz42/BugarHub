
-- Migration 012
-- Grant minimum class management privileges.
-- RLS policies and guard_class_changes() remain responsible
-- for role and ownership restrictions.

-- Allow authenticated users to insert class data.
GRANT INSERT (
    title,
    class_type,
    description,
    trainer_id,
    class_date,
    start_time,
    end_time,
    location,
    capacity,
    created_by
)
ON TABLE public.classes
TO authenticated;

-- Allow updates only on editable class information.
-- status, enrolled_count, and created_by remain protected.
GRANT UPDATE (
    title,
    class_type,
    description,
    trainer_id,
    class_date,
    start_time,
    end_time,
    location,
    capacity
)
ON TABLE public.classes
TO authenticated;

-- Allow DELETE at the SQL privilege level.
-- The existing RLS policy still restricts deletion to Admin.
GRANT DELETE
ON TABLE public.classes
TO authenticated;
