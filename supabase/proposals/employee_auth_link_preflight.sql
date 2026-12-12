-- READ ONLY. Run manually in the intended project only after reviewing each query.
SELECT current_database(), current_user, to_regclass('public.employee') AS employee_table,
       to_regclass('auth.users') AS auth_users_table, to_regclass('public.employee_auth_link') AS existing_link_table;
SELECT column_name, data_type, character_maximum_length, is_nullable, column_default
FROM information_schema.columns WHERE table_schema='public' AND table_name='employee_auth_link' ORDER BY ordinal_position;
SELECT conname, contype, pg_get_constraintdef(oid) AS definition
FROM pg_constraint WHERE conrelid=to_regclass('public.employee_auth_link') ORDER BY conname;
SELECT indexname, indexdef FROM pg_indexes WHERE schemaname='public' AND tablename='employee_auth_link';
SELECT relrowsecurity, relforcerowsecurity FROM pg_class WHERE oid=to_regclass('public.employee_auth_link');
SELECT policyname, roles, cmd, qual, with_check FROM pg_policies WHERE schemaname='public' AND tablename='employee_auth_link';
SELECT grantee, privilege_type FROM information_schema.role_table_grants WHERE table_schema='public' AND table_name='employee_auth_link' ORDER BY grantee,privilege_type;
-- If the table exists, inspect duplicate/orphan counts using reviewed column names separately.
-- Do not print user IDs or run the CREATE proposal against existing data.
