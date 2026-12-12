-- PROPOSAL ONLY: Phase 3C. Never run by application startup.
-- Review privileges, expiration, retention and deployment before live installation.
BEGIN;
CREATE TABLE public.employee_invitation (
  invitation_id UUID PRIMARY KEY,
  employee_id CHAR(8) NOT NULL REFERENCES public.employee(employee_id),
  requested_by CHAR(8) NOT NULL REFERENCES public.employee(employee_id),
  normalized_email VARCHAR(254) NOT NULL,
  idempotency_key UUID NOT NULL UNIQUE,
  state VARCHAR(16) NOT NULL CHECK (state IN ('sending','sent','reconcile','failed','accepted','revoked','expired')),
  provider_user_id UUID,
  attempts INTEGER NOT NULL DEFAULT 1 CHECK (attempts BETWEEN 1 AND 3),
  created_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT now(),
  expires_at TIMESTAMPTZ NOT NULL,
  CHECK (expires_at > created_at),
  CHECK (normalized_email = lower(btrim(normalized_email))),
  CHECK (state <> 'accepted' OR provider_user_id IS NOT NULL)
);
CREATE UNIQUE INDEX employee_invitation_open_employee
  ON public.employee_invitation(employee_id)
  WHERE state IN ('sending','sent','reconcile','failed');
CREATE UNIQUE INDEX employee_invitation_open_email
  ON public.employee_invitation(normalized_email)
  WHERE state IN ('sending','sent','reconcile','failed');
ALTER TABLE public.employee_invitation ENABLE ROW LEVEL SECURITY;
CREATE INDEX employee_invitation_employee_history ON public.employee_invitation(employee_id,created_at);
CREATE INDEX employee_invitation_email_history ON public.employee_invitation(normalized_email,created_at);
REVOKE ALL ON TABLE public.employee_invitation FROM PUBLIC, anon, authenticated;
-- No client policies. Review narrow server-role grants before deployment.
COMMIT;

