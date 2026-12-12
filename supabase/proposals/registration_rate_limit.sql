-- PROPOSAL ONLY. Apply only after review in a separate staging project.
BEGIN;
CREATE TABLE public.registration_rate_limit (
  auth_user_id UUID PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  window_start TIMESTAMPTZ NOT NULL,
  attempts INTEGER NOT NULL CHECK (attempts BETWEEN 1 AND 6)
);
ALTER TABLE public.registration_rate_limit ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.registration_rate_limit FROM PUBLIC, anon, authenticated;
-- Review narrow backend privileges and retention/cleanup before enabling.
COMMIT;
