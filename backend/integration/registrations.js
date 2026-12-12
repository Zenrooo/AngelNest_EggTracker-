// Actual HTTP/service/SQL, disposable PostgreSQL and read-only fake identity lookup.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {createFinalApp} from '../src/final-api.js';
const require=createRequire(import.meta.url);
const {PGlite}=require('../../.tmp/pg-qa/node_modules/@electric-sql/pglite');
const ids=Array.from({length:5},(_,i)=>String(i+1).repeat(8)+'-'+String(i+1).repeat(4)+'-4'+String(i+1).repeat(3)+'-8'+String(i+1).repeat(3)+'-'+String(i+1).repeat(12));
const tokens=ids.map((_,i)=>'isolated-registration-session-token-'+i);
test('registration lifecycle with isolated PostgreSQL and mocked Supabase identity verification',async t=>{
 const pg=new PGlite();let server,base,users,lookupMode='found',lookups=0,failDecision=false,afterLookup;
 const db={query:(s,v)=>pg.query(s,v),write:fn=>pg.transaction(client=>fn({query:async(s,v)=>{
  if(failDecision&&s.includes("SET state='approved'"))throw Error('private-database-fixture');return client.query(s,v);
 }}))};
 const auth={getUser:async token=>tokens.includes(token)?{data:{user:users[tokens.indexOf(token)]}}:{error:{status:401}}};
 const identityProvider={lookup:async id=>{
  lookups++;if(afterLookup)await afterLookup();
  if(lookupMode==='error')throw Error('private-provider-fixture');
  if(lookupMode==='missing')return null;
  const user=users.find(u=>u.id===id);return {...user,...(lookupMode==='unconfirmed'?{email_confirmed_at:null}:lookupMode==='changed'?{email:'changed@example.invalid'}:lookupMode==='wrong'?{id:ids[3]}:{})};
 }};
 async function start(enabled=true){if(server)await new Promise(r=>server.close(r));server=createFinalApp(db,auth,{registrations:{enabled,identityProvider}}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base='http://127.0.0.1:'+server.address().port+'/api';}
 async function reset(){
  await pg.exec("DELETE FROM employee_registration;DELETE FROM employee_invitation;DELETE FROM employee_auth_link WHERE employee_id IN ('EMP-0002','EMP-0004');UPDATE employee SET status='Active',position=CASE WHEN employee_id IN ('EMP-0001','EMP-0005') THEN 'Farm Manager' ELSE 'Farm Worker' END;");
  users=ids.map((id,i)=>({id,email:'fixture'+i+'@example.invalid',email_confirmed_at:'2026-12-11T00:00:00Z'}));lookups=0;lookupMode='found';failDecision=false;afterLookup=null;await start();
 }
 async function call(path,status=200,{token=tokens[0],method='GET',body}={}){
  const response=await fetch(base+path,{method,headers:{'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  const data=await response.json();assert.equal(response.status,status,method+' '+path+' '+JSON.stringify(data));
  assert.doesNotMatch(JSON.stringify(data),/private-database-fixture|private-provider-fixture|isolated-registration-session-token|auth_user_id/);return {data,response};
 }
 async function request(index=1,body={fname:'Applicant',lname:'Fixture'},status=200){return (await call('/registration-requests',status,{token:tokens[index],method:'POST',body})).data.registration;}
 const approve=(id,status=200,employee_id='EMP-0002',token=tokens[0])=>call('/employee-registrations/'+id+'/approve',status,{token,method:'POST',body:{employee_id}});
 const linkedCount=async()=>Number((await pg.query("SELECT count(*) FROM employee_auth_link WHERE employee_id='EMP-0002'")).rows[0].count);
 try{
  await pg.exec('CREATE ROLE anon;CREATE ROLE authenticated;');await pg.exec(readFileSync(new URL('../../supabase/initial_schema_reviewed.sql',import.meta.url),'utf8'));
  await pg.exec(`CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);
   CREATE TABLE employee_auth_link(auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id),employee_id char(8) NOT NULL UNIQUE REFERENCES employee);
   INSERT INTO auth.users VALUES ${ids.map(id=>"('"+id+"')").join(',')};
   INSERT INTO employee(employee_id,fname,lname,position,status) VALUES('EMP-0001','Manager','Fixture','Farm Manager','Active'),('EMP-0002','Worker','Fixture','Farm Worker','Active'),('EMP-0003','Staff','Fixture','Farm Worker','Active'),('EMP-0004','Other','Fixture','Farm Worker','Active'),('EMP-0005','Second','Manager','Farm Manager','Active');
   INSERT INTO employee_auth_link VALUES('${ids[0]}','EMP-0001'),('${ids[2]}','EMP-0003'),('${ids[4]}','EMP-0005');`);
  await pg.exec(readFileSync(new URL('../../supabase/proposals/employee_invitations.sql',import.meta.url),'utf8'));
  await pg.exec(readFileSync(new URL('../../supabase/proposals/employee_registrations.sql',import.meta.url),'utf8'));
  await t.test('proposal installs with RLS and no authenticated browser grants',async()=>{
   assert.equal((await pg.query("SELECT relrowsecurity FROM pg_class WHERE oid='employee_registration'::regclass")).rows[0].relrowsecurity,true);
   assert.equal((await pg.query("SELECT has_table_privilege('authenticated','employee_registration','SELECT') AS allowed")).rows[0].allowed,false);
   assert.equal(Number((await pg.query("SELECT count(*) FROM pg_policies WHERE tablename='employee_registration'")).rows[0].count),0);
  });
  await t.test('verified registration uses server identity and coalesces duplicate concurrent requests',async()=>{
   await reset();const results=await Promise.all(Array.from({length:4},()=>request()));assert.equal(new Set(results.map(r=>r.registration_id)).size,1);
   assert.equal(results[0].email,users[1].email);assert.equal(results[0].state,'pending');assert.equal(await linkedCount(),0);
   assert.equal(Number((await pg.query('SELECT count(*) FROM employee_registration')).rows[0].count),1);
   assert.deepEqual((await call('/registration-requests/me',200,{token:tokens[1]})).data,{registration:results[0],linked:false});
  });
  await t.test('unverified sessions, malformed names and applicant role/employee/email claims are rejected',async()=>{
   await reset();users[1].email_confirmed_at=null;await request(1,undefined,403);users[1].email_confirmed_at='2026-12-11';await start();
   for(const body of [{fname:'',lname:'Fixture'},{fname:'A',lname:'x'.repeat(21)},{fname:'A',lname:'B',position:'Farm Manager'},{fname:'A',lname:'B',employee_id:'EMP-0001'},{fname:'A',lname:'B',email:'manager@example.invalid'}])await request(1,body,400);
   assert.equal(Number((await pg.query('SELECT count(*) FROM employee_registration')).rows[0].count),0);
   await call('/registration-requests/me',401,{token:null});await call('/employee-registrations',401,{token:'invalid-token-value-with-enough-length'});
  });
  await t.test('pending applicants cannot access business operations or manager decisions',async()=>{
   await reset();const row=await request();
   for(const path of ['/users/me','/employees','/customers','/expenses','/inventory','/dashboard'])await call(path,403,{token:tokens[1]});
   await call('/employee-registrations',403,{token:tokens[1]});
   for(const index of [1,2]){
    await approve(row.registration_id,403,'EMP-0002',tokens[index]);
    await call('/employee-registrations/'+row.registration_id+'/reject',403,{token:tokens[index],method:'POST',body:{}});
   }
   assert.equal(lookups,0);assert.equal(await linkedCount(),0);
  });
  await t.test('active manager approves once with recorded metadata and no role changes',async()=>{
   await reset();const row=await request();const result=(await approve(row.registration_id)).data.registration;
   assert.equal(result.state,'approved');assert.equal(result.employee_id,'EMP-0002');
   const saved=(await pg.query('SELECT * FROM employee_registration')).rows[0];assert.equal(saved.decided_by,'EMP-0001');assert.ok(saved.decided_at);
   const me=(await call('/users/me',200,{token:tokens[1]})).data.employee;assert.equal(me.position,'Farm Worker');assert.equal(me.employee_id,'EMP-0002');
   await call('/expenses',403,{token:tokens[1]});await call('/employees',403,{token:tokens[1]});await approve(row.registration_id,409);
  });
  await t.test('self-approval and privileged target records cannot be used for elevation',async()=>{
   await reset();const row=await request();await approve(row.registration_id,409,'EMP-0005');
   await pg.query('INSERT INTO employee_registration(registration_id,auth_user_id,verified_email,fname,lname) VALUES($1,$2,$3,$4,$5)',[randomUUID(),ids[0],users[0].email,'Manager','Fixture']);
   const own=(await pg.query('SELECT registration_id FROM employee_registration WHERE auth_user_id=$1',[ids[0]])).rows[0];
   await approve(own.registration_id,403);assert.equal(await linkedCount(),0);
   await call('/employee-registrations/'+row.registration_id+'/approve',400,{method:'POST',body:{employee_id:'EMP-0002',position:'Farm Manager'}});
  });
  await t.test('rejection is final and never links an account',async()=>{
   await reset();const row=await request();const response=await call('/employee-registrations/'+row.registration_id+'/reject',200,{method:'POST',body:{}});
   assert.equal(response.data.registration.state,'rejected');assert.equal((await request()).state,'rejected');await approve(row.registration_id,409);assert.equal(await linkedCount(),0);
   const listed=(await call('/employee-registrations?state=rejected')).data;assert.equal(listed.registrations.length,1);
  });
  await t.test('approval requires current existing confirmed matching Supabase identity',async()=>{
   for(const mode of ['missing','unconfirmed','changed','wrong','error']){
    await reset();const row=await request();lookupMode=mode;await approve(row.registration_id,mode==='error'?503:409);assert.equal(await linkedCount(),0);
   }
  });
  await t.test('inactive and conflicting employee/account mappings remain unchanged',async()=>{
   await reset();let row=await request();await pg.query("UPDATE employee SET status='Inactive' WHERE employee_id='EMP-0002'");await approve(row.registration_id,409);
   await reset();row=await request();await pg.query("INSERT INTO employee_auth_link VALUES($1,'EMP-0002')",[ids[3]]);await approve(row.registration_id,409);
   await reset();row=await request();await pg.query("INSERT INTO employee_auth_link VALUES($1,'EMP-0004')",[ids[1]]);await approve(row.registration_id,409);
  });
  await t.test('manager demotion or target inactivation during provider lookup is rechecked',async()=>{
   await reset();let row=await request();afterLookup=()=>pg.query("UPDATE employee SET position='Farm Worker' WHERE employee_id='EMP-0001'");await approve(row.registration_id,403);assert.equal(await linkedCount(),0);
   await reset();row=await request();afterLookup=()=>pg.query("UPDATE employee SET status='Inactive' WHERE employee_id='EMP-0002'");await approve(row.registration_id,409);assert.equal(await linkedCount(),0);
  });
  await t.test('decision failure rolls back inserted account link and pending metadata',async()=>{
   await reset();const row=await request();failDecision=true;await approve(row.registration_id,503);assert.equal(await linkedCount(),0);
   assert.equal((await pg.query('SELECT state,decided_at FROM employee_registration')).rows[0].state,'pending');failDecision=false;await approve(row.registration_id);
  });
  await t.test('concurrent managers and competing applicants cannot create duplicate mappings',async()=>{
   await reset();let row=await request();
   const results=await Promise.all([tokens[0],tokens[4]].map(token=>fetch(base+'/employee-registrations/'+row.registration_id+'/approve',{method:'POST',headers:{authorization:'Bearer '+token,'content-type':'application/json'},body:JSON.stringify({employee_id:'EMP-0002'})})));
   assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);assert.equal(await linkedCount(),1);
   await reset();const a=await request(),b=await request(3);
   const competing=await Promise.all([a,b].map(row=>fetch(base+'/employee-registrations/'+row.registration_id+'/approve',{method:'POST',headers:{authorization:'Bearer '+tokens[0],'content-type':'application/json'},body:JSON.stringify({employee_id:'EMP-0002'})})));
   assert.deepEqual(competing.map(r=>r.status).sort(),[200,409]);assert.equal(await linkedCount(),1);
  });
  await t.test('open invitation blocks approval until deliberately revoked',async()=>{
   await reset();const row=await request();await pg.query(`INSERT INTO employee_invitation(invitation_id,employee_id,requested_by,normalized_email,idempotency_key,state,expires_at) VALUES($1,'EMP-0002','EMP-0001',$2,$3,'sent',now()+interval '1 hour')`,[randomUUID(),users[1].email,randomUUID()]);
   await approve(row.registration_id,409);assert.equal(await linkedCount(),0);await pg.query("UPDATE employee_invitation SET state='revoked'");await approve(row.registration_id);
  });
  await t.test('bounded requests return retry information without deleting durable idempotency',async()=>{
   await reset();for(let n=0;n<5;n++)await request();const result=await call('/registration-requests',429,{token:tokens[1],method:'POST',body:{fname:'Applicant',lname:'Fixture'}});
   assert.equal(result.response.headers.get('retry-after'),'900');assert.equal(Number((await pg.query('SELECT count(*) FROM employee_registration')).rows[0].count),1);
  });
  await t.test('disabled lifecycle and existing manager login remain compatible',async()=>{
   await reset();await start(false);assert.deepEqual((await call('/registration/capabilities')).data,{enabled:false});
   await call('/registration-requests/me',404,{token:tokens[1]});await call('/employee-registrations',404);await call('/users/me');assert.equal(lookups,0);
  });
 }finally{if(server)await new Promise(r=>server.close(r));await pg.close();}
});
