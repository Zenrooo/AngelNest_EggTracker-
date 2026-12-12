// Invitation tests use only a disposable PostgreSQL engine and a mocked provider.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {createEmployeeInvitations} from '../src/employee-invitations.js';
import {createFinalApp} from '../src/final-api.js';
const require=createRequire(import.meta.url);
const {PGlite}=require(process.env.EGGTRACK_PGLITE_MODULE || '../../.tmp/pg-qa/node_modules/@electric-sql/pglite');
const managerId='11111111-1111-4111-8111-111111111111',employeeId='22222222-2222-4222-8222-222222222222',otherId='33333333-3333-4333-8333-333333333333';
const managerToken='isolated-manager-session-token',employeeToken='isolated-employee-session-token',otherToken='isolated-other-session-token';
const rejects=(promise,status,code)=>assert.rejects(promise,error=>error.status===status&&(!code||error.code===code)&&!error.message.includes('private-secret'));

test('employee invitation state machine with disposable PostgreSQL',async t=>{
 const pg=new PGlite();
 let time=Date.now(),sends=0,mode='sent',confirmed=true,failFinalize=0,failLink=false,emailOverride=null;
 const auth={
  async getUser(token){
   const id=token===managerToken?managerId:token===employeeToken?employeeId:token===otherToken?otherId:null;
   return id?{data:{user:{id,email:emailOverride || (id===managerId?'manager@example.invalid':'employee@example.invalid'),email_confirmed_at:confirmed?'2026-12-11T00:00:00Z':null}}}:{error:{status:401}};
  },
 };
 const db={write:fn=>pg.transaction(client=>fn({query:async(sql,values)=>{
  if(sql.includes('SET provider_user_id') && failFinalize>0){failFinalize--;throw new Error('private-secret');}
  if(sql.startsWith('INSERT INTO public.employee_auth_link') && failLink)throw new Error('private-secret');
  return client.query(sql,values);
 }}))};
 const provider={
  async send(){sends++;await new Promise(r=>setTimeout(r,3));if(mode==='throw')throw new Error('private-secret');return mode==='sent'?{kind:'sent',userId:employeeId}:mode==='known'?{kind:'unknown',userId:employeeId}:mode==='failed'?{kind:'not_sent'}:{kind:'unknown'};},
  async lookup(id){return id===employeeId?{id,email:'employee@example.invalid',confirmed}:null;},
 };
 let service=createEmployeeInvitations({db,auth,admin:provider,clock:()=>time});
 const request=(key=randomUUID(),body={email:'employee@example.invalid'},id='EMP-0002',token=managerToken)=>service.request(token,id,body,key);
 async function reset(){
  await pg.exec("DELETE FROM public.employee_invitation; DELETE FROM employee_auth_link WHERE employee_id<>'EMP-0001'; UPDATE employee SET status='Active',position=CASE WHEN employee_id='EMP-0001' THEN 'Farm Manager' ELSE 'Farm Worker' END;");
  time=Date.now();sends=0;mode='sent';confirmed=true;failFinalize=0;failLink=false;emailOverride=null;
  service=createEmployeeInvitations({db,auth,admin:provider,clock:()=>time});
 }
 try{
  await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
  await pg.exec(readFileSync(new URL('../../supabase/initial_schema_reviewed.sql',import.meta.url),'utf8'));
  await pg.exec(`CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
    CREATE TABLE employee_auth_link(auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,employee_id char(8) NOT NULL UNIQUE REFERENCES employee(employee_id),created_at timestamptz NOT NULL DEFAULT now());
    INSERT INTO auth.users VALUES('${managerId}'),('${employeeId}'),('${otherId}');
    INSERT INTO employee(employee_id,fname,lname,position,status) VALUES('EMP-0001','Manager','Fixture','Farm Manager','Active'),('EMP-0002','Employee','Fixture','Farm Worker','Active'),('EMP-0003','Other','Fixture','Farm Worker','Active');
    INSERT INTO employee_auth_link(auth_user_id,employee_id) VALUES('${managerId}','EMP-0001');`);
  await pg.exec(readFileSync(new URL('../../supabase/proposals/employee_invitations.sql',import.meta.url),'utf8'));
  await t.test('proposal installs with RLS and denies browser roles',async()=>{
   const {rows}=await pg.query("SELECT relrowsecurity,has_table_privilege('authenticated','public.employee_invitation','SELECT') AS client_access FROM pg_class WHERE oid='public.employee_invitation'::regclass");
   assert.equal(rows[0].relrowsecurity,true);assert.equal(rows[0].client_access,false);
  });
  await t.test('only verified active managers may request; no caller role claims',async()=>{
   await reset();
   await rejects(request(randomUUID(),undefined,undefined,null),401);
   await rejects(request(randomUUID(),undefined,undefined,'invalid-authentication-token'),401);
   for(const role of ['Farm Worker','Inventory Staff','Sales Staff','Accountant']){
    await pg.query("UPDATE employee SET position=$1 WHERE employee_id='EMP-0001'",[role]);
    await rejects(request(),403);
   }
   await pg.query("UPDATE employee SET position='Farm Manager',status='Inactive' WHERE employee_id='EMP-0001'");
   await rejects(request(),403);assert.equal(sends,0);
  });
  await t.test('validation, inactive or missing employee, and existing links reject before delivery',async()=>{
   await reset();
   await rejects(request(randomUUID(),{email:'bad'}),400);
   await rejects(request(randomUUID(),{email:'employee@example.invalid',position:'Farm Manager'}),400);
   await rejects(request(randomUUID(),{email:'employee@example.invalid'},'BAD'),400);
   await rejects(request('bad-key'),400);
   await rejects(request(randomUUID(),undefined,'EMP-9999'),409);
   await pg.query("UPDATE employee SET status='Inactive' WHERE employee_id='EMP-0002'");
   await rejects(request(),409);await pg.query("UPDATE employee SET status='Active' WHERE employee_id='EMP-0002'");
   await pg.query("INSERT INTO employee_auth_link(auth_user_id,employee_id) VALUES($1,'EMP-0002')",[employeeId]);
   await rejects(request(),409);assert.equal(sends,0);
  });
  await t.test('idempotent and competing requests cannot send duplicates; response hides email and Auth IDs',async()=>{
   await reset();const key=randomUUID();
   const jobs=await Promise.all(Array.from({length:5},()=>request(key,{email:' Employee@Example.Invalid '})));
   assert.equal(sends,1);assert.equal(new Set(jobs.map(row=>row.invitation_id)).size,1);
   await rejects(request(),409);
   await rejects(request(randomUUID(),undefined,'EMP-0003'),409);
   await rejects(request(key,{email:'different@example.invalid'}),409);
   assert.equal((await request(key)).state,'sent');
   assert.doesNotMatch(JSON.stringify(jobs),/employee@example.invalid|22222222/);
  });
  await t.test('verified matching invitee accepts atomically and keeps database role; login works afterwards',async()=>{
   await reset();const job=await request();
   await rejects(service.accept(otherToken,job.invitation_id),403);
   emailOverride='different@example.invalid';await rejects(service.accept(employeeToken,job.invitation_id),403);emailOverride=null;
   confirmed=false;await rejects(service.accept(employeeToken,job.invitation_id),403);confirmed=true;
   const result=await service.accept(employeeToken,job.invitation_id);
   assert.deepEqual(result,{employee_id:'EMP-0002',state:'accepted'});
   await rejects(service.accept(employeeToken,job.invitation_id),409,'INVITATION_ALREADY_ACCEPTED');
   await rejects(service.revoke(managerToken,job.invitation_id),409);
   const dbForApp={query:(s,v)=>pg.query(s,v),write:db.write};
   const server=createFinalApp(dbForApp,auth).listen(0,'127.0.0.1');
   await new Promise(r=>server.once('listening',r));
   try{
    const headers={authorization:'Bearer '+employeeToken};
    const base='http://127.0.0.1:'+server.address().port+'/api';
    const response=await fetch(base+'/users/me',{headers});
    assert.equal(response.status,200);assert.equal((await response.json()).employee.position,'Farm Worker');
    assert.equal((await fetch(base+'/expenses',{headers})).status,403);
    await pg.query("UPDATE employee SET status='Inactive' WHERE employee_id='EMP-0002'");
    assert.equal((await fetch(base+'/users/me',{headers})).status,403);
   }finally{await new Promise(r=>server.close(r));}
  });
  await t.test('acceptance conflicts, inactivation and failed link writes cannot leave a half-accepted job',async()=>{
   await reset();const job=await request();
   await pg.query("INSERT INTO employee_auth_link(auth_user_id,employee_id) VALUES($1,'EMP-0003')",[employeeId]);
   await rejects(service.accept(employeeToken,job.invitation_id),409);
   await pg.query("DELETE FROM employee_auth_link WHERE employee_id='EMP-0003'");
   await pg.query("UPDATE employee SET status='Inactive' WHERE employee_id='EMP-0002'");
   await rejects(service.accept(employeeToken,job.invitation_id),409);
   await pg.query("UPDATE employee SET status='Active' WHERE employee_id='EMP-0002'");
   failLink=true;await rejects(service.accept(employeeToken,job.invitation_id),503);failLink=false;
   assert.equal((await service.status(managerToken,job.invitation_id)).state,'sent');
   assert.equal(Number((await pg.query("SELECT count(*) FROM employee_auth_link WHERE employee_id='EMP-0002'")).rows[0].count),0);
   await service.accept(employeeToken,job.invitation_id);
   assert.equal(sends,1);
  });
  await t.test('expiration and revocation block old invitations, including after an external send',async()=>{
   await reset();const old=await request();time+=3600001;
   await rejects(service.accept(employeeToken,old.invitation_id),410);
   assert.equal((await service.status(managerToken,old.invitation_id)).state,'expired');
   const fresh=await request();
   assert.notEqual(fresh.invitation_id,old.invitation_id);
   await service.revoke(managerToken,fresh.invitation_id);
   await rejects(service.accept(employeeToken,fresh.invitation_id),410);
   await rejects(service.retry(managerToken,fresh.invitation_id),410);
  });
  await t.test('unknown provider outcome never automatically resends, including after restart',async()=>{
   await reset();mode='throw';const key=randomUUID();const unknown=await request(key);
   assert.equal(unknown.state,'reconcile');assert.equal(sends,1);
   service=createEmployeeInvitations({db,auth,admin:provider,clock:()=>time});
   assert.equal((await request(key)).state,'reconcile');
   await rejects(service.retry(managerToken,unknown.invitation_id),409,'RECONCILIATION_REQUIRED');
   assert.equal((await service.reconcile(managerToken,unknown.invitation_id)).state,'reconcile');
   assert.equal(sends,1);
  });
  await t.test('revocation during provider dispatch cannot reopen or link the invitation',async()=>{
   await reset();
   let release,started;
   const gate=new Promise(resolve=>{release=resolve;});
   const ready=new Promise(resolve=>{started=resolve;});
   const delayed={...provider,send:async()=>{sends++;started();await gate;return {kind:'sent',userId:employeeId};}};
   const slow=createEmployeeInvitations({db,auth,admin:delayed,clock:()=>time});
   const pending=slow.request(managerToken,'EMP-0002',{email:'employee@example.invalid'},randomUUID());
   await ready;
   const row=(await pg.query('SELECT invitation_id FROM employee_invitation')).rows[0];
   await slow.revoke(managerToken,row.invitation_id);
   release();
   assert.equal((await pending).state,'revoked');
   await rejects(slow.accept(employeeToken,row.invitation_id),410);
   assert.equal(sends,1);
  });
  await t.test('known account reconciliation requires matching confirmed provider identity',async()=>{
   await reset();mode='known';confirmed=false;const unknown=await request();
   assert.equal((await service.reconcile(managerToken,unknown.invitation_id)).state,'reconcile');
   confirmed=true;
   assert.equal((await service.reconcile(managerToken,unknown.invitation_id)).state,'sent');
   await service.accept(employeeToken,unknown.invitation_id);
   assert.equal(sends,1);
  });
  await t.test('only proven pre-delivery failures allow bounded explicit retries',async()=>{
   await reset();mode='failed';const failed=await request();
   assert.equal(failed.state,'failed');
   await pg.query("UPDATE employee SET status='Inactive' WHERE employee_id='EMP-0002'");
   await rejects(service.retry(managerToken,failed.invitation_id),409);
   await pg.query("UPDATE employee SET status='Active' WHERE employee_id='EMP-0002'");
   await service.retry(managerToken,failed.invitation_id);await service.retry(managerToken,failed.invitation_id);
   await rejects(service.retry(managerToken,failed.invitation_id),409);
   assert.equal(sends,3);
  });
  await t.test('journal failure after provider success fails closed and preserves restart reconciliation',async()=>{
   await reset();failFinalize=2;const key=randomUUID();
   await rejects(request(key),503,'INVITATION_UNAVAILABLE');
   const row=(await pg.query('SELECT * FROM employee_invitation')).rows[0];
   assert.equal(row.state,'sending');
   service=createEmployeeInvitations({db,auth,admin:provider,clock:()=>time});
   assert.equal((await request(key)).state,'sending');
   assert.equal((await service.reconcile(managerToken,row.invitation_id)).state,'reconcile');
   await rejects(service.retry(managerToken,row.invitation_id),409);
   assert.equal(sends,1);
   await reset();failFinalize=1;const recoverable=await request();
   assert.equal(recoverable.state,'reconcile');
   await service.reconcile(managerToken,recoverable.invitation_id);
   await service.accept(employeeToken,recoverable.invitation_id);
   assert.equal(sends,1);
  });
 }finally{await pg.close();}
});

