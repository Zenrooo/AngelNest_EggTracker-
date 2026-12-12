BEGIN;

SET search_path = public;

DROP VIEW     IF EXISTS public.v_daily_summary;
DROP TABLE    IF EXISTS public.sale_detail        CASCADE;
DROP TABLE    IF EXISTS public.sale               CASCADE;
DROP TABLE    IF EXISTS public.customer           CASCADE;
DROP TABLE    IF EXISTS public.expense            CASCADE;
DROP TABLE    IF EXISTS public.expense_category   CASCADE;
DROP TABLE    IF EXISTS public.inventory          CASCADE;
DROP TABLE    IF EXISTS public.production_detail  CASCADE;
DROP TABLE    IF EXISTS public.production         CASCADE;
DROP TABLE    IF EXISTS public.egg_size           CASCADE;
DROP TABLE    IF EXISTS public.employee           CASCADE;
DROP FUNCTION IF EXISTS public.fn_check_sale_stock() CASCADE;

CREATE TABLE public.employee (
    employee_id  CHAR(8)      NOT NULL,
    fname        VARCHAR(20)  NOT NULL,
    mname        VARCHAR(20),
    lname        VARCHAR(20)  NOT NULL,
    position     VARCHAR(20)  NOT NULL,
    contact_no   CHAR(11),
    status       VARCHAR(8)   NOT NULL,

    CONSTRAINT pk_employee PRIMARY KEY (employee_id),
    CONSTRAINT ck_employee_id
        CHECK (employee_id ~ '^EMP-[0-9]{4}$'),
    CONSTRAINT ck_employee_position
        CHECK (position IN ('Farm Worker', 'Inventory Staff', 'Sales Staff',
                            'Accountant', 'Farm Manager')),
    CONSTRAINT ck_employee_contact
        CHECK (contact_no IS NULL OR contact_no ~ '^09[0-9]{9}$'),
    CONSTRAINT ck_employee_status
        CHECK (status IN ('Active', 'Inactive'))
);

CREATE TABLE public.egg_size (
    size_id     CHAR(4)        NOT NULL,
    size_name   VARCHAR(11)    NOT NULL,
    unit_price  NUMERIC(7,2)   NOT NULL,

    CONSTRAINT pk_egg_size PRIMARY KEY (size_id),
    CONSTRAINT uq_egg_size_name UNIQUE (size_name),
    CONSTRAINT ck_size_id
        CHECK (size_id ~ '^SZ[0-9]{2}$'),
    CONSTRAINT ck_size_name
        CHECK (size_name IN ('Small', 'Medium', 'Large', 'Extra Large')),
    CONSTRAINT ck_size_unit_price
        CHECK (unit_price > 0.00)
);

CREATE TABLE public.production (
    production_id    CHAR(10)  NOT NULL,
    production_date  DATE      NOT NULL,
    employee_id      CHAR(8)   NOT NULL,

    CONSTRAINT pk_production PRIMARY KEY (production_id),
    CONSTRAINT ck_production_id
        CHECK (production_id ~ '^PRD-[0-9]{6}$'),
    CONSTRAINT fk_production_employee
        FOREIGN KEY (employee_id) REFERENCES public.employee (employee_id)
        ON UPDATE CASCADE ON DELETE RESTRICT
);

CREATE TABLE public.production_detail (
    production_id  CHAR(10)  NOT NULL,
    size_id        CHAR(4)   NOT NULL,
    quantity       INTEGER   NOT NULL,

    CONSTRAINT pk_production_detail PRIMARY KEY (production_id, size_id),
    CONSTRAINT fk_proddetail_production
        FOREIGN KEY (production_id) REFERENCES public.production (production_id)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_proddetail_size
        FOREIGN KEY (size_id) REFERENCES public.egg_size (size_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT ck_proddetail_quantity
        CHECK (quantity >= 0)
);

CREATE TABLE public.inventory (
    inventory_id      CHAR(10)  NOT NULL,
    inventory_date    DATE      NOT NULL,
    size_id           CHAR(4)   NOT NULL,
    starting_stock    INTEGER   NOT NULL,
    quantity_produced INTEGER   NOT NULL,
    quantity_sold     INTEGER   NOT NULL,
    available_stock   INTEGER   NOT NULL,
    employee_id       CHAR(8)   NOT NULL,

    CONSTRAINT pk_inventory PRIMARY KEY (inventory_id),
    CONSTRAINT uq_inventory_date_size UNIQUE (inventory_date, size_id),
    CONSTRAINT ck_inventory_id
        CHECK (inventory_id ~ '^INV-[0-9]{6}$'),
    CONSTRAINT fk_inventory_size
        FOREIGN KEY (size_id) REFERENCES public.egg_size (size_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_inventory_employee
        FOREIGN KEY (employee_id) REFERENCES public.employee (employee_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT ck_inventory_starting  CHECK (starting_stock    >= 0),
    CONSTRAINT ck_inventory_produced  CHECK (quantity_produced >= 0),
    CONSTRAINT ck_inventory_sold      CHECK (quantity_sold     >= 0),
    CONSTRAINT ck_inventory_available CHECK (available_stock   >= 0),
    CONSTRAINT ck_inventory_formula
        CHECK (available_stock = starting_stock + quantity_produced - quantity_sold)
);

CREATE TABLE public.customer (
    customer_id    CHAR(8)      NOT NULL,
    customer_name  VARCHAR(50)  NOT NULL,
    contact_no     CHAR(11),

    CONSTRAINT pk_customer PRIMARY KEY (customer_id),
    CONSTRAINT ck_customer_id
        CHECK (customer_id ~ '^CUS-[0-9]{4}$'),
    CONSTRAINT ck_customer_contact
        CHECK (contact_no IS NULL OR contact_no ~ '^09[0-9]{9}$')
);

CREATE TABLE public.sale (
    sale_no       CHAR(10)       NOT NULL,
    sale_date     DATE           NOT NULL,
    sale_type     VARCHAR(7)     NOT NULL,
    customer_id   CHAR(8),
    employee_id   CHAR(8)        NOT NULL,
    total_amount  NUMERIC(9,2)   NOT NULL,

    CONSTRAINT pk_sale PRIMARY KEY (sale_no),
    CONSTRAINT ck_sale_no
        CHECK (sale_no ~ '^SAL-[0-9]{6}$'),
    CONSTRAINT ck_sale_type
        CHECK (sale_type IN ('Walk-in', 'Online')),
    CONSTRAINT fk_sale_customer
        FOREIGN KEY (customer_id) REFERENCES public.customer (customer_id)
        ON UPDATE CASCADE ON DELETE SET NULL,
    CONSTRAINT fk_sale_employee
        FOREIGN KEY (employee_id) REFERENCES public.employee (employee_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT ck_sale_total
        CHECK (total_amount > 0.00)
);

CREATE TABLE public.sale_detail (
    sale_no        CHAR(10)       NOT NULL,
    size_id        CHAR(4)        NOT NULL,
    quantity_sold  INTEGER        NOT NULL,
    unit_price     NUMERIC(7,2)   NOT NULL,
    line_total     NUMERIC(9,2)   NOT NULL,

    CONSTRAINT pk_sale_detail PRIMARY KEY (sale_no, size_id),
    CONSTRAINT fk_saledetail_sale
        FOREIGN KEY (sale_no) REFERENCES public.sale (sale_no)
        ON UPDATE CASCADE ON DELETE CASCADE,
    CONSTRAINT fk_saledetail_size
        FOREIGN KEY (size_id) REFERENCES public.egg_size (size_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT ck_saledetail_quantity
        CHECK (quantity_sold >= 1),
    CONSTRAINT ck_saledetail_price
        CHECK (unit_price > 0.00),
    CONSTRAINT ck_saledetail_line_total
        CHECK (line_total >= 0.00
               AND line_total = quantity_sold * unit_price)
);

CREATE TABLE public.expense_category (
    category_id    CHAR(4)      NOT NULL,
    category_name  VARCHAR(30)  NOT NULL,

    CONSTRAINT pk_expense_category PRIMARY KEY (category_id),
    CONSTRAINT uq_expense_category_name UNIQUE (category_name),
    CONSTRAINT ck_category_id
        CHECK (category_id ~ '^CT[0-9]{2}$'),
    CONSTRAINT ck_category_name
        CHECK (category_name IN ('Chicken Feed', 'Supplies', 'Utilities',
                                 'Other Farm Expenses'))
);

CREATE TABLE public.expense (
    expense_id    CHAR(10)       NOT NULL,
    expense_date  DATE           NOT NULL,
    category_id   CHAR(4)        NOT NULL,
    expense_desc  VARCHAR(100)   NOT NULL,
    amount        NUMERIC(9,2)   NOT NULL,
    employee_id   CHAR(8)        NOT NULL,

    CONSTRAINT pk_expense PRIMARY KEY (expense_id),
    CONSTRAINT ck_expense_id
        CHECK (expense_id ~ '^EXP-[0-9]{6}$'),
    CONSTRAINT fk_expense_category
        FOREIGN KEY (category_id) REFERENCES public.expense_category (category_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT fk_expense_employee
        FOREIGN KEY (employee_id) REFERENCES public.employee (employee_id)
        ON UPDATE CASCADE ON DELETE RESTRICT,
    CONSTRAINT ck_expense_amount
        CHECK (amount > 0.00)
);

CREATE INDEX idx_production_date      ON public.production (production_date);
CREATE INDEX idx_production_employee  ON public.production (employee_id);
CREATE INDEX idx_proddetail_size      ON public.production_detail (size_id);
CREATE INDEX idx_inventory_size       ON public.inventory (size_id);
CREATE INDEX idx_inventory_employee   ON public.inventory (employee_id);
CREATE INDEX idx_sale_date            ON public.sale (sale_date);
CREATE INDEX idx_sale_customer        ON public.sale (customer_id);
CREATE INDEX idx_sale_employee        ON public.sale (employee_id);
CREATE INDEX idx_saledetail_size      ON public.sale_detail (size_id);
CREATE INDEX idx_expense_date         ON public.expense (expense_date);
CREATE INDEX idx_expense_category     ON public.expense (category_id);
CREATE INDEX idx_expense_employee     ON public.expense (employee_id);

CREATE OR REPLACE FUNCTION public.fn_check_sale_stock()
RETURNS TRIGGER
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
    v_sale_date  DATE;
    v_available  INTEGER;
BEGIN
    SELECT sale_date INTO v_sale_date
    FROM public.sale
    WHERE sale_no = NEW.sale_no;

    SELECT available_stock INTO v_available
    FROM public.inventory
    WHERE inventory_date = v_sale_date
      AND size_id = NEW.size_id;

    IF v_available IS NULL THEN
        RAISE EXCEPTION 'No inventory record for size % on %',
            NEW.size_id, v_sale_date;
    END IF;

    IF NEW.quantity_sold > v_available THEN
        RAISE EXCEPTION 'Quantity sold (%) exceeds available stock (%) for size % on %',
            NEW.quantity_sold, v_available, NEW.size_id, v_sale_date;
    END IF;

    RETURN NEW;
END;
$$;

CREATE TRIGGER trg_sale_detail_check_stock
    BEFORE INSERT OR UPDATE OF quantity_sold, size_id ON public.sale_detail
    FOR EACH ROW
    EXECUTE FUNCTION public.fn_check_sale_stock();

CREATE VIEW public.v_daily_summary
WITH (security_invoker = on) AS
WITH days AS (
    SELECT production_date AS day FROM public.production
    UNION
    SELECT sale_date FROM public.sale
    UNION
    SELECT expense_date FROM public.expense
),
prod AS (
    SELECT p.production_date AS day, SUM(pd.quantity) AS eggs_produced
    FROM public.production p
    JOIN public.production_detail pd ON pd.production_id = p.production_id
    GROUP BY p.production_date
),
sales AS (
    SELECT s.sale_date AS day,
           SUM(sd.quantity_sold) AS eggs_sold,
           SUM(sd.line_total)    AS revenue
    FROM public.sale s
    JOIN public.sale_detail sd ON sd.sale_no = s.sale_no
    GROUP BY s.sale_date
),
exp AS (
    SELECT expense_date AS day, SUM(amount) AS expenses
    FROM public.expense
    GROUP BY expense_date
)
SELECT d.day,
       COALESCE(prod.eggs_produced, 0)  AS eggs_produced,
       COALESCE(sales.eggs_sold, 0)     AS eggs_sold,
       COALESCE(sales.revenue, 0)       AS total_sales_revenue,
       COALESCE(exp.expenses, 0)        AS total_expenses,
       COALESCE(sales.revenue, 0) - COALESCE(exp.expenses, 0) AS net_profit_loss
FROM days d
LEFT JOIN prod  ON prod.day  = d.day
LEFT JOIN sales ON sales.day = d.day
LEFT JOIN exp   ON exp.day   = d.day
ORDER BY d.day;

DO $$
DECLARE
    t TEXT;
BEGIN
    FOREACH t IN ARRAY ARRAY[
        'employee', 'egg_size', 'production', 'production_detail', 'inventory',
        'customer', 'sale', 'sale_detail', 'expense_category', 'expense'
    ]
    LOOP
        EXECUTE format('ALTER TABLE public.%I ENABLE ROW LEVEL SECURITY', t);
        EXECUTE format(
            'CREATE POLICY %I ON public.%I FOR ALL TO authenticated USING (true) WITH CHECK (true)',
            t || '_authenticated_all', t
        );
    END LOOP;
END;
$$;

INSERT INTO public.egg_size (size_id, size_name, unit_price) VALUES
    ('SZ01', 'Small',       6.00),
    ('SZ02', 'Medium',      7.00),
    ('SZ03', 'Large',       8.00),
    ('SZ04', 'Extra Large', 9.00);

INSERT INTO public.expense_category (category_id, category_name) VALUES
    ('CT01', 'Chicken Feed'),
    ('CT02', 'Supplies'),
    ('CT03', 'Utilities'),
    ('CT04', 'Other Farm Expenses');

COMMIT;
