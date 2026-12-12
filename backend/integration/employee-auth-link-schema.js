import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
const require=createRequire(import.meta.url),{PGlite}=require('../../.tmp/pg-qa/node_modules/@electric-sql/pglite');
test('proposed link schema enforces one-to-one identity and denies browser roles',async()=>{
 const pg=new PGlite();
 try{
  await pg.exec("CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);CREATE TABLE employee(employee_id char(8) PRIMARY KEY);INSERT INTO auth.users VALUES('11111111-1111-4111-8111-111111111111'),('22222222-2222-4222-8222-222222222222');INSERT INTO employee VALUES('EMP-0001'),('EMP-0002');");
  const migration=readFileSync(new URL('../../supabase/proposals/employee_auth_link.sql',import.meta.url),'utf8');await pg.exec(migration);
  await pg.exec("INSERT INTO employee_auth_link(auth_user_id,employee_id) VALUES('11111111-1111-4111-8111-111111111111','EMP-0001')");
  await assert.rejects(pg.exec("INSERT INTO employee_auth_link(auth_user_id,employee_id) VALUES('22222222-2222-4222-8222-222222222222','EMP-0001')"));
  await assert.rejects(pg.exec("INSERT INTO employee_auth_link(auth_user_id,employee_id) VALUES('11111111-1111-4111-8111-111111111111','EMP-0002')"));
  await assert.rejects(pg.exec("INSERT INTO employee_auth_link(auth_user_id,employee_id) VALUES('33333333-3333-4333-8333-333333333333','EMP-0002')"));
  assert.equal((await pg.query("SELECT relrowsecurity FROM pg_class WHERE oid='employee_auth_link'::regclass")).rows[0].relrowsecurity,true);
  assert.equal((await pg.query("SELECT has_table_privilege('authenticated','employee_auth_link','INSERT') AS allowed")).rows[0].allowed,false);
  await assert.rejects(pg.exec(migration));
 }finally{await pg.close();}
});
