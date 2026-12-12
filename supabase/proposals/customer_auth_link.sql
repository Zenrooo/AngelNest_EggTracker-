-- PROPOSAL ONLY: customer login. Review, then run once in the Supabase SQL editor.
-- Mirrors employee_auth_link: it only connects a Supabase Auth login to an existing
-- customer record. The six paper entities (Employee, Production, Inventory, Sale,
-- Customer, Expense) are unchanged. A customer sees only the sales stored under
-- their own Customer_ID (the Customer-Sale 1:M relationship).
BEGIN;
CREATE TABLE public.customer_auth_link (
  auth_user_id UUID PRIMARY KEY,
  customer_id  CHAR(8) NOT NULL UNIQUE REFERENCES public.customer(customer_id),
  login_email  VARCHAR(254) NOT NULL,
  created_by   CHAR(8) NOT NULL REFERENCES public.employee(employee_id),
  created_at   TIMESTAMPTZ NOT NULL DEFAULT now()
);
ALTER TABLE public.customer_auth_link ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON TABLE public.customer_auth_link FROM PUBLIC, anon, authenticated;
COMMIT;
