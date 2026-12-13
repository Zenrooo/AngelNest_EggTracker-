-- EggTrack employee self-registration and manager approval.
-- Combines supabase/proposals/employee_registrations.sql and registration_rate_limit.sql
-- into one additive migration. Safe to re-run: it only creates objects that are missing
-- and never drops, truncates or rewrites existing data.
--
-- Requires (already present on the EggTrack project): public.employee,
-- public.employee_auth_link and Supabase's auth.users.
-- Run once in Supabase Dashboard -> SQL Editor. Then set EGGTRACK_REGISTRATION_ENABLED=true
-- and SUPABASE_SECRET_KEY in the backend .env and restart the backend.
BEGIN;

CREATE TABLE IF NOT EXISTS public.employee_registration (
  registration_id UUID PRIMARY KEY,
  -- Deleting a test user in Authentication -> Users also removes their request.
  auth_user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  verified_email VARCHAR(254) NOT NULL CHECK (verified_email=lower(btrim(verified_email))),
  fname VARCHAR(20) NOT NULL CHECK (length(btrim(fname)) BETWEEN 1 AND 20),
  lname VARCHAR(20) NOT NULL CHECK (length(btrim(lname)) BETWEEN 1 AND 20),
  state VARCHAR(12) NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','approved','rejected')),
  requested_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  decided_at TIMESTAMPTZ,
  decided_by CHAR(8) REFERENCES public.employee(employee_id),
  employee_id CHAR(8) REFERENCES public.employee(employee_id),
  CHECK ((state='pending' AND decided_at IS NULL AND decided_by IS NULL AND employee_id IS NULL)
    OR (state='approved' AND decided_at IS NOT NULL AND decided_by IS NOT NULL AND employee_id IS NOT NULL)
    OR (state='rejected' AND decided_at IS NOT NULL AND decided_by IS NOT NULL AND employee_id IS NULL)),
  CHECK (decided_at IS NULL OR decided_at>=requested_at)
);
CREATE INDEX IF NOT EXISTS employee_registration_review ON public.employee_registration(state,requested_at,registration_id);
CREATE UNIQUE INDEX IF NOT EXISTS employee_registration_approved_employee ON public.employee_registration(employee_id) WHERE state='approved';

-- Shared per-account limit for access requests (5 per 15 minutes).
CREATE TABLE IF NOT EXISTS public.registration_rate_limit (
  auth_user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  window_start TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts BETWEEN 1 AND 6)
);

-- Only the Express backend (database owner connection) uses these tables.
-- Browser roles get no access; RLS is on with no policies.
ALTER TABLE public.employee_registration ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.registration_rate_limit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.employee_registration FROM PUBLIC, anon, authenticated;
REVOKE ALL ON TABLE public.registration_rate_limit FROM PUBLIC, anon, authenticated;

COMMIT;

-- Optional check after running (read-only):
-- SELECT to_regclass('public.employee_registration') AS registrations,
--        to_regclass('public.registration_rate_limit') AS rate_limit;
