-- PROPOSAL ONLY: Phase 3F. Never executed by application startup.
-- Requires reviewed employee_auth_link UNIQUE(auth_user_id), UNIQUE(employee_id).
-- Review narrow server-role grants, retention and Auth/signup configuration before use.
BEGIN;
CREATE TABLE public.employee_registration (
  registration_id UUID PRIMARY KEY,
  auth_user_id UUID NOT NULL UNIQUE REFERENCES auth.users(id),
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
CREATE INDEX employee_registration_review ON public.employee_registration(state,requested_at,registration_id);
CREATE UNIQUE INDEX employee_registration_approved_employee ON public.employee_registration(employee_id) WHERE state='approved';
ALTER TABLE public.employee_registration ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.employee_registration FROM PUBLIC,anon,authenticated;
-- No browser policies or permission changes. Apply approved server-role grants separately.
COMMIT;
