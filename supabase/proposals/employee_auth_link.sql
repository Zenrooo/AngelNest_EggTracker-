-- PROPOSAL ONLY: initial installation into a separately verified empty staging schema.
-- Do not run against an existing employee_auth_link. Review preflight and grants first.
BEGIN;
CREATE TABLE public.employee_auth_link (
  auth_user_id UUID PRIMARY KEY REFERENCES auth.users(id),
  employee_id CHAR(8) NOT NULL UNIQUE REFERENCES public.employee(employee_id),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.employee_auth_link ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.employee_auth_link FROM PUBLIC, anon, authenticated;
-- The primary key and unique constraint create the required indexes. No client policies.
-- Review narrowly scoped server privileges separately. No live grants are made here.
COMMIT;
