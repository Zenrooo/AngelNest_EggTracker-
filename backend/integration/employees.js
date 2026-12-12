// Disposable PostgreSQL and test-only Auth identities. Never reads .env.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {createFinalApp} from '../src/final-api.js';
const require=createRequire(import.meta.url);
const {PGlite}=require(process.env.EGGTRACK_PGLITE_MODULE || '../../.tmp/pg-qa/node_modules/@electric-sql/pglite');

test('employee administration and complete role matrix against isolated PostgreSQL',async t=>{
 const pg=new PGlite();
 let server,base,db,fail=false,collision=false;
 const authId='11111111-1111-4111-8111-111111111111';
 const unlinkedId='22222222-2222-4222-8222-222222222222';
 const token='isolated-valid-employee-session';
 const headers={authorization:'Bearer '+token,'content-type':'application/json'};
 const auth={getUser:async value=>value===token?{data:{user:{id:authId}}}:value==='isolated-unlinked-session'?{data:{user:{id:unlinkedId}}}:{error:{status:401}}};
 async function restart(){
  if(server)await new Promise(r=>server.close(r));
  server=createFinalApp(db,auth).listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));
  base='http://127.0.0.1:'+server.address().port+'/api';
 }
 async function call(path,status=200,method='GET',body,requestHeaders=headers){
  const response=await fetch(base+path,{method,headers:requestHeaders,body:body===undefined?undefined:JSON.stringify(body)});
  const data=await response.json();
  assert.equal(response.status,status,method+' '+path+' '+JSON.stringify(data));
  return {data,response};
 }
 try{
  await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
  await pg.exec(readFileSync(new URL('../../supabase/initial_schema_reviewed.sql',import.meta.url),'utf8'));
  await pg.exec(`CREATE SCHEMA auth;
   CREATE TABLE auth.users(id uuid PRIMARY KEY);
   CREATE TABLE employee_auth_link(auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,employee_id char(8) NOT NULL UNIQUE REFERENCES employee(employee_id),created_at timestamptz NOT NULL DEFAULT now());
   INSERT INTO auth.users VALUES('${authId}'),('${unlinkedId}');
   INSERT INTO employee(employee_id,fname,mname,lname,position,status) VALUES('EMP-0001','First','Middle','Manager','Farm Manager','Active'),('EMP-0002','Other',NULL,'Employee','Sales Staff','Active');
   INSERT INTO employee_auth_link(auth_user_id,employee_id) VALUES('${authId}','EMP-0001');
   INSERT INTO customer VALUES('CUS-0000','Fixture customer',NULL);
   INSERT INTO production VALUES('PRD-000001','2026-12-01','EMP-0002');
   INSERT INTO production_detail VALUES('PRD-000001','SZ01',60);
   INSERT INTO inventory VALUES('INV-000001','2026-12-01','SZ01',0,60,30,30,'EMP-0002');
   INSERT INTO sale VALUES('SAL-000001','2026-12-01','Walk-in','CUS-0000','EMP-0002',180.00);
   INSERT INTO sale_detail VALUES('SAL-000001','SZ01',30,6.00,180.00);
   INSERT INTO expense VALUES('EXP-000001','2026-12-01','CT02','Fixture',1.25,'EMP-0002');`);
  db={
   query:async(s,v)=>{if(fail && !s.includes('employee_auth_link'))throw new Error('database-secret-details');return pg.query(s,v);},
   write:fn=>pg.transaction(client=>fn({query:async(s,v)=>{
    if(fail)throw new Error('database-secret-details');
    if(collision&&s.includes('INSERT INTO public.employee')){collision=false;return {rows:[]};}
    return client.query(s,v);
   }})),
  };
  await restart();
  const snapshot=async()=>JSON.stringify(await Promise.all(['production','production_detail','inventory','sale','sale_detail','expense','customer'].map(table=>pg.query('SELECT * FROM '+table))));
  const original=await snapshot();
  await t.test('all five roles retain their resource permissions and dashboard visibility',async()=>{
   for(const role of ['Farm Manager','Farm Worker','Inventory Staff','Sales Staff','Accountant']){
    await pg.query("UPDATE employee SET position=$1 WHERE employee_id='EMP-0001'",[role]);
    await restart();
    const manager=role==='Farm Manager',sales=['Farm Manager','Sales Staff','Accountant'].includes(role),costs=['Farm Manager','Accountant'].includes(role);
    for(const path of ['/employees','/users','/employees/EMP-0002','/users/EMP-0002'])await call(path,manager?200:403);
    await call('/customers',sales?200:403);
    await call('/customers/CUS-0000',['Farm Manager','Sales Staff'].includes(role)?200:403);
    for(const path of ['/eggs','/production','/inventory','/trays','/egg-sizes','/users/me'])await call(path);
    await call('/sales',sales?200:403);await call('/expenses',costs?200:403);
    const summary=(await call('/dashboard')).data.summary;
    assert.equal(Object.hasOwn(summary,'revenue'),sales);
    assert.equal(Object.hasOwn(summary,'expenses'),costs);
    await call('/eggs',['Farm Manager','Farm Worker'].includes(role)?400:403,'POST',{});
    await call('/sales',['Farm Manager','Sales Staff'].includes(role)?400:403,'POST',{});
    await call('/expenses',costs?400:403,'POST',{});
    await call('/customers',['Farm Manager','Sales Staff'].includes(role)?400:403,'POST',{});
    await call('/employees',manager?400:403,'POST',{});
    if(!manager)await call('/employees/EMP-0002',403,'PATCH',{position:'Farm Manager'});
   }
   await pg.query("UPDATE employee SET position='Farm Manager' WHERE employee_id='EMP-0001'");
   await restart();
  });
  await t.test('manager creates unlinked employee records with protected IDs',async()=>{
   collision=true;
   const {data,response}=await call('/employees',201,'POST',{fname:'  New ',lname:'Employee',position:'Farm Worker',status:'Active'});
   assert.equal(data.user.employee_id,'EMP-0000');assert.equal(data.user.fname,'New');assert.equal(data.user.contact_no,null);
   assert.equal(response.headers.get('location'),'/api/employees/EMP-0000');
   assert.equal(collision,false);
   assert.equal(Number((await pg.query("SELECT count(*) FROM employee_auth_link WHERE employee_id='EMP-0000'")).rows[0].count),0);
   await assert.rejects(pg.query("INSERT INTO employee(employee_id,fname,lname,position,status) VALUES('EMP-0000','Duplicate','Test','Farm Worker','Active')"),{code:'23505'});
   await call('/employees',400,'POST',{employee_id:'EMP-0001',fname:'Overwrite',lname:'Denied',position:'Farm Manager',status:'Active'});
   await call('/users',201,'POST',{fname:'Alias',lname:'Employee',position:'Inventory Staff',status:'Inactive'});
  });
  await t.test('partial and legacy complete corrections retain references and optional fields',async()=>{
   await call('/employees/EMP-0002',200,'PATCH',{fname:'Corrected',mname:'Middle',contact_no:'09000000000'});
   let row=(await call('/users/EMP-0002')).data.user;
   assert.equal(row.position,'Sales Staff');assert.equal(row.mname,'Middle');
   await call('/users/EMP-0002',200,'PATCH',{fname:'Complete',lname:'Correction',position:'Accountant',status:'Active'});
   row=(await call('/employees/EMP-0002')).data.user;
   assert.equal(row.contact_no,'09000000000');
   await call('/employees/EMP-0002',200,'PATCH',{mname:null,contact_no:null});
   await call('/employees/EMP-9999',404);
   await call('/employees/EMP-9999',404,'PATCH',{fname:'Unknown'});
   await call('/employees/bad',400);
   assert.equal(await snapshot(),original);
  });
  await t.test('invalid names, roles, statuses, contacts and unknown fields are rejected',async()=>{
   for(const body of [{},{fname:''},{fname:'x'.repeat(21)},{fname:'Bad\u0000name'},{mname:''},{position:'Production Staff'},{status:'active'},{contact_no:'123'},{contact_no:9000000000},{role:'Farm Manager'},{auth_user_id:authId}]){
    await call('/employees/EMP-0002',400,'PATCH',body);
   }
   await call('/employees',400,'POST',{fname:'Missing',lname:'Status',position:'Farm Worker'});
   const malformed=await fetch(base+'/employees',{method:'POST',headers,body:'{'});
   assert.equal(malformed.status,400);
   assert.equal((await fetch(base+'/employees',{method:'POST',headers:{...headers,'content-type':'text/plain'},body:'{}'})).status,415);
   const large=await fetch(base+'/employees',{method:'PATCH',headers,body:JSON.stringify({fname:'x'.repeat(9000)})});
   assert.equal(large.status,413);
  });
  await t.test('self revocation blocked; another employee role change applies next request',async()=>{
   await call('/employees/EMP-0001',409,'PATCH',{status:'Inactive'});
   await call('/users/EMP-0001',409,'PATCH',{position:'Accountant'});
   await call('/employees/EMP-0001',200,'PATCH',{fname:'Manager corrected'});
   await pg.query("INSERT INTO employee_auth_link(auth_user_id,employee_id) VALUES($1,'EMP-0002')",[unlinkedId]);
   const other={...headers,authorization:'Bearer isolated-unlinked-session'};
   await call('/expenses',200,'GET',undefined,other);
   await call('/employees/EMP-0002',200,'PATCH',{position:'Farm Worker'});
   await call('/expenses',403,'GET',undefined,other);
   await call('/employees/EMP-0002',200,'PATCH',{status:'Inactive'});
   await call('/users/me',403,'GET',undefined,other);
   await pg.query("DELETE FROM employee_auth_link WHERE employee_id='EMP-0002'");
  });
  await t.test('duplicate links rejected by the installed schema constraints',async()=>{
   await assert.rejects(pg.query("INSERT INTO employee_auth_link(auth_user_id,employee_id) VALUES($1,'EMP-0002')",[authId]),{code:'23505'});
   await assert.rejects(pg.query("INSERT INTO employee_auth_link(auth_user_id,employee_id) VALUES($1,'EMP-0001')",[unlinkedId]),{code:'23505'});
   assert.equal(Number((await pg.query('SELECT count(*) FROM employee_auth_link')).rows[0].count),1);
  });
  await t.test('missing, invalid, unknown, inactive and unrecognized identities denied',async()=>{
   await restart();
   for(const [path,method]of [['/employees','GET'],['/employees','POST'],['/employees/EMP-0002','PATCH']])await call(path,401,method,method==='GET'?undefined:{},{'content-type':'application/json'});
   await call('/employees',401,'GET',undefined,{authorization:'Bearer intentionally-invalid-session'});
   await call('/users/me',403,'GET',undefined,{authorization:'Bearer isolated-unlinked-session'});
   await pg.query("UPDATE employee SET status='Inactive' WHERE employee_id='EMP-0001'");
   await call('/users/me',403);
   await pg.query("UPDATE employee SET status='Active' WHERE employee_id='EMP-0001'");
   // Unknown role remains denied even if an external schema stops enforcing its CHECK.
   const guarded={...db,query:async(s,v)=>s.includes('employee_auth_link')?{rows:[{employee_id:'EMP-0001',position:'Administrator',status:'Active'}]}:db.query(s,v)};
   const originalDb=db;db=guarded;await restart();await call('/users/me',403);db=originalDb;await restart();
  });
  await t.test('administrator role rechecked after transaction lock and errors sanitized',async()=>{
   const previous=db;
   db={...db,write:fn=>pg.transaction(client=>fn({query:async(s,v)=>s.includes('FOR SHARE')?{rows:[{position:'Farm Worker',status:'Active'}]}:client.query(s,v)}))};
   await restart();
   await call('/employees/EMP-0002',403,'PATCH',{position:'Farm Manager'});
   db=previous;await restart();
   fail=true;
   for(const [path,method,body]of [['/employees','GET'],['/employees/EMP-0002','PATCH',{fname:'Denied'}]]){
    const {data}=await call(path,503,method,body);
    assert.doesNotMatch(JSON.stringify(data),/database-secret-details/);
   }
   fail=false;
  });
  await t.test('concurrent employee creation allocates unique records',async()=>{
   const results=await Promise.all(Array.from({length:6},(_,i)=>call('/employees',201,'POST',{fname:'Concurrent',lname:String(i),position:'Farm Worker',status:'Inactive'})));
   assert.equal(new Set(results.map(r=>r.data.user.employee_id)).size,6);
   assert.equal(await snapshot(),original);
  });
  await t.test('staff roles perform their farm workflows against disposable data',async()=>{
   const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
   await pg.query("UPDATE employee SET position='Farm Worker' WHERE employee_id='EMP-0001'");
   await call('/eggs',201,'POST',{production_date:date,lines:[{size_id:'SZ02',quantity:60}]});
   assert.equal((await call('/inventory')).data.inventory.find(row=>row.size_id==='SZ02').available_stock,60);
   await pg.query("UPDATE employee SET position='Sales Staff' WHERE employee_id='EMP-0001'");
   await call('/sales',201,'POST',{sale_date:date,sale_type:'Walk-in',customer_id:'CUS-0000',lines:[{size_id:'SZ02',quantity:30}]});
   assert.equal((await call('/inventory')).data.inventory.find(row=>row.size_id==='SZ02').available_stock,30);
   await call('/sales',409,'POST',{sale_date:date,sale_type:'Walk-in',customer_id:'CUS-0000',lines:[{size_id:'SZ02',quantity:31}]});
   assert.equal((await call('/inventory')).data.inventory.find(row=>row.size_id==='SZ02').available_stock,30);
   await pg.query("UPDATE employee SET position='Accountant' WHERE employee_id='EMP-0001'");
   await call('/expenses',201,'POST',{expense_date:date,category_id:'CT02',expense_desc:'Isolated role workflow',amount:'1.25'});
   assert.ok((await call('/expenses')).data.expenses.some(row=>row.expense_desc==='Isolated role workflow'));
   await pg.query("UPDATE employee SET position='Farm Manager' WHERE employee_id='EMP-0001'");
   const summary=(await call('/dashboard')).data.summary;
   assert.equal(Number(summary.produced),120);
   assert.equal(Number(summary.available),60);
   assert.equal(Number(summary.eggs_sold),60);
   assert.equal(Number(summary.revenue),390);
   assert.equal(Number(summary.expenses),2.5);
  });
 }finally{if(server)await new Promise(r=>server.close(r));await pg.close();}
});

