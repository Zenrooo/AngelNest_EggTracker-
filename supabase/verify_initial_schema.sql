-- Read-only checks: run individually as project owner AFTER installation.
-- 1. Exactly ten application tables, all rowsecurity = true.
SELECT tablename, rowsecurity
FROM pg_tables
WHERE schemaname = 'public'
ORDER BY tablename;

-- 2. Four rows each; original prices are per EGG, not per tray.
SELECT size_id, size_name, unit_price FROM public.egg_size ORDER BY size_id;
SELECT category_id, category_name FROM public.expense_category ORDER BY category_id;

-- 3. No transactions seeded: the daily report should initially return zero rows.
SELECT * FROM public.v_daily_summary ORDER BY day;
SELECT relname, reloptions FROM pg_class
WHERE oid = 'public.v_daily_summary'::regclass;
-- reloptions must contain security_invoker=on (or equivalent true).

-- 4. Expected zero policies for these ten application tables.
SELECT tablename, policyname, roles, cmd, qual, with_check
FROM pg_policies WHERE schemaname = 'public'
ORDER BY tablename, policyname;

-- 5. Expected false privileges for both API roles on every listed table/view.
SELECT r.role_name, c.relname,
       has_table_privilege(r.role_name, c.oid, 'SELECT') AS can_select,
       has_table_privilege(r.role_name, c.oid, 'INSERT') AS can_insert,
       has_table_privilege(r.role_name, c.oid, 'UPDATE') AS can_update,
       has_table_privilege(r.role_name, c.oid, 'DELETE') AS can_delete
FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace
CROSS JOIN (VALUES ('anon'), ('authenticated')) AS r(role_name)
WHERE n.nspname = 'public' AND c.relkind IN ('r', 'v')
ORDER BY c.relname, r.role_name;

-- 6. Expected zero rows: no incomplete stock trigger/function installed.
SELECT tgname FROM pg_trigger
WHERE tgrelid = 'public.sale_detail'::regclass AND NOT tgisinternal;
SELECT proname FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace
WHERE n.nspname = 'public' AND proname = 'fn_check_sale_stock';

-- 7. Review primary/foreign/check/unique constraints and indexes.
SELECT conrelid::regclass AS table_name, conname, pg_get_constraintdef(oid)
FROM pg_constraint WHERE connamespace = 'public'::regnamespace
ORDER BY table_name, conname;
SELECT tablename, indexname, indexdef FROM pg_indexes
WHERE schemaname = 'public' ORDER BY tablename, indexname;
-- Includes 12 explicit secondary indexes plus PK/UNIQUE backing indexes.
