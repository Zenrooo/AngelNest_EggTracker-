-- Metadata only. Run before and after installation on the intended project.
BEGIN READ ONLY;
SELECT current_database(), current_user;
WITH required(name) AS (VALUES ('auth.users'),('public.employee'),('public.employee_auth_link'),
 ('public.customer'),('public.sale'),('public.sale_detail'),('public.egg_size'),('public.inventory'),
 ('public.customer_auth_link'),('public.customer_order'),('public.customer_order_detail'),
 ('public.customer_order_status_history'))
SELECT name,to_regclass(name) AS installed FROM required ORDER BY name;

SELECT table_name,column_name,data_type,is_nullable,character_maximum_length,numeric_precision,numeric_scale
FROM information_schema.columns WHERE table_schema='public' AND table_name IN
 ('customer','employee','employee_auth_link','customer_auth_link','egg_size','sale','sale_detail',
 'inventory','customer_order','customer_order_detail','customer_order_status_history')
ORDER BY table_name,ordinal_position;

SELECT relname,conname,pg_get_constraintdef(c.oid) AS definition
FROM pg_constraint c JOIN pg_class r ON r.oid=c.conrelid
WHERE r.relnamespace='public'::regnamespace AND relname IN
 ('employee_auth_link','customer_auth_link','sale','egg_size','inventory','customer_order','customer_order_detail','customer_order_status_history')
ORDER BY relname,conname;
SELECT tablename,indexdef FROM pg_indexes WHERE schemaname='public'
 AND (tablename LIKE 'customer_order%' OR tablename='customer_auth_link');
SELECT relname,relrowsecurity FROM pg_class WHERE relnamespace='public'::regnamespace AND relkind='r'
 AND (relname LIKE 'customer_order%' OR relname='customer_auth_link');
SELECT tablename,policyname,roles,cmd FROM pg_policies WHERE schemaname='public'
 AND (tablename LIKE 'customer_order%' OR tablename='customer_auth_link');
SELECT table_name,grantee,privilege_type FROM information_schema.table_privileges WHERE table_schema='public'
 AND (table_name LIKE 'customer_order%' OR table_name='customer_auth_link') AND grantee IN ('PUBLIC','anon','authenticated');
COMMIT;
