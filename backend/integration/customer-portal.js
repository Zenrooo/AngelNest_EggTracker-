import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {createFinalApp} from '../src/final-api.js';
const require=createRequire(import.meta.url),{PGlite}=require('../../.tmp/pg-qa/node_modules/@electric-sql/pglite');
const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333'];
const tokens=ids.map((_,i)=>'isolated-customer-token-'+i+'-fixture');
test('customer portal uses only verified identity to read linked customer purchases',async()=>{
 const pg=new PGlite();let server;
 try{
  await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated;');await pg.exec(readFileSync(new URL('../../supabase/initial_schema_reviewed.sql',import.meta.url),'utf8'));
  await pg.exec(`CREATE TABLE customer_auth_link(auth_user_id uuid PRIMARY KEY,customer_id char(8) UNIQUE NOT NULL REFERENCES customer);
   CREATE TABLE employee_auth_link(auth_user_id uuid PRIMARY KEY,employee_id char(8) UNIQUE NOT NULL REFERENCES employee);
   INSERT INTO customer VALUES('CUS-0001','First fixture',NULL),('CUS-0002','Second fixture',NULL);
   INSERT INTO customer_auth_link VALUES('${ids[0]}','CUS-0001'),('${ids[1]}','CUS-0002');
   INSERT INTO employee(employee_id,fname,lname,position,status) VALUES('EMP-0001','Test','Manager','Farm Manager','Active');
   INSERT INTO sale(sale_no,sale_date,sale_type,customer_id,employee_id,total_amount) VALUES('SAL-000001','2026-12-01','Walk-in','CUS-0001','EMP-0001',10),('SAL-000002','2026-12-02','Walk-in','CUS-0002','EMP-0001',20);`);
  const app=createFinalApp({query:(s,v)=>pg.query(s,v),write:fn=>pg.transaction(fn)},{getUser:async token=>tokens.includes(token)?{data:{user:{id:ids[tokens.indexOf(token)]}}}:{error:{status:401}}});
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
  const call=(path,token)=>fetch(base+path,{headers:token?{authorization:'Bearer '+token}:{}});
  assert.equal((await call('/api/customer/me')).status,401);
  assert.equal((await call('/api/customer/me',tokens[2])).status,403);
  assert.equal((await call('/api/customer/me?customer_id=CUS-0002',tokens[0])).status,400);
  assert.equal((await call('/api/customer/CUS-0002',tokens[0])).status,403);
  for(const [index,expected] of [[0,'CUS-0001'],[1,'CUS-0002']]){
   const response=await call('/api/customer/me',tokens[index]);assert.equal(response.status,200);const body=await response.json();
   assert.equal(body.customer.customer_id,expected);assert.equal(body.purchases.length,1);assert.equal(body.purchases[0].sale_no,index?'SAL-000002':'SAL-000001');
   assert.equal((await call('/api/employees',tokens[index])).status,403);
  }
 }finally{if(server)await new Promise(r=>server.close(r));await pg.close();}
});
