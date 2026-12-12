-- Customer sign-in links and pending online orders for EggTrack.
-- Apply this migration to the existing EggTrack PostgreSQL database before enabling the portal.
CREATE TABLE IF NOT EXISTS public.customer_auth_link (
  auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  customer_id char(8) NOT NULL UNIQUE REFERENCES public.customer(customer_id) ON UPDATE CASCADE ON DELETE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS public.customer_order (
  order_id char(10) PRIMARY KEY,
  customer_id char(8) NOT NULL REFERENCES public.customer(customer_id) ON UPDATE CASCADE,
  status varchar(20) NOT NULL DEFAULT 'Pending' CHECK (status IN ('Pending','Confirmed','Rejected','Completed')),
  notes varchar(250),
  total_amount numeric(12,2) NOT NULL CHECK (total_amount >= 0),
  sale_no char(10) UNIQUE REFERENCES public.sale(sale_no) ON UPDATE CASCADE,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS customer_order_customer_created_idx ON public.customer_order(customer_id,created_at DESC);
CREATE INDEX IF NOT EXISTS customer_order_status_created_idx ON public.customer_order(status,created_at DESC);

CREATE TABLE IF NOT EXISTS public.customer_order_detail (
  order_id char(10) NOT NULL REFERENCES public.customer_order(order_id) ON DELETE CASCADE,
  size_id char(4) NOT NULL REFERENCES public.egg_size(size_id) ON UPDATE CASCADE,
  trays integer NOT NULL CHECK (trays > 0),
  quantity_eggs integer NOT NULL CHECK (quantity_eggs = trays * 30),
  unit_price numeric(10,2) NOT NULL CHECK (unit_price >= 0),
  line_total numeric(12,2) NOT NULL CHECK (line_total = unit_price * quantity_eggs),
  PRIMARY KEY(order_id,size_id)
);

CREATE TABLE IF NOT EXISTS public.customer_order_status_history (
  history_id bigserial PRIMARY KEY,
  order_id char(10) NOT NULL REFERENCES public.customer_order(order_id) ON DELETE CASCADE,
  status varchar(20) NOT NULL CHECK (status IN ('Pending','Confirmed','Rejected','Completed')),
  changed_by char(8) REFERENCES public.employee(employee_id) ON UPDATE CASCADE,
  changed_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.customer_auth_link ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_order ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_order_detail ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.customer_order_status_history ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.customer_auth_link, public.customer_order, public.customer_order_detail, public.customer_order_status_history FROM PUBLIC, anon, authenticated;
