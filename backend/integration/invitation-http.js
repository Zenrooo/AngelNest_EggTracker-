// HTTP -> actual invitation service -> disposable PostgreSQL; all admin/Auth operations are fixtures.
import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {createFinalApp} from '../src/final-api.js';
const require=createRequire(import.meta.url);
const {PGlite}=require(process.env.EGGTRACK_PGLITE_MODULE || '../../.tmp/pg-qa/node_modules/@electric-sql/pglite');
const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333','44444444-4444-4444-8444-444444444444'];
const tokens=['isolated-http-manager-token','isolated-http-recipient-token','isolated-http-wrong-user-token','isolated-http-staff-token'];
test('invitation HTTP lifecycle with isolated PostgreSQL and mocked administration',async t=>{
 const pg=new PGlite();
 let server,base,sends=0,time=Date.now(),mode='sent',confirmed=true,email='employee@example.invalid',failAcceptance=false;
 const auth={getUser:async token=>{
  const index=tokens.indexOf(token);
  return index<0?{error:{status:401}}:{data:{user:{id:ids[index],email:index===1?email:'other@example.invalid',email_confirmed_at:confirmed?'2026-12-11T00:00:00Z':null}}};
 }};
 const db={query:(s,v)=>pg.query(s,v),write:fn=>pg.transaction(client=>fn({query:async(s,v)=>{
  if(failAcceptance && s.includes("SET state='accepted'"))throw new Error('private-database-secret');
  return client.query(s,v);
 }}))};
 const admin={send:async()=>{
  sends++;await new Promise(r=>setTimeout(r,3));
  if(mode==='unknown')throw new Error('private-provider-secret');
  return mode==='failed'?{kind:'not_sent'}:{kind:'sent',userId:ids[1]};
 },lookup:async id=>({id,email:'employee@example.invalid',confirmed:true})};
 async function restart(enabled=true){
  if(server)await new Promise(r=>server.close(r));
  server=createFinalApp(db,auth,{invitations:{enabled,admin,clock:()=>time}}).listen(0,'127.0.0.1');
  await new Promise(r=>server.once('listening',r));base='http://127.0.0.1:'+server.address().port+'/api';
 }
 async function reset(){
  await pg.exec("DELETE FROM employee_invitation; DELETE FROM employee_auth_link WHERE employee_id='EMP-0002'; UPDATE employee SET status='Active',position=CASE WHEN employee_id='EMP-0001' THEN 'Farm Manager' ELSE 'Farm Worker' END;");
  sends=0;time=Date.now();mode='sent';confirmed=true;email='employee@example.invalid';failAcceptance=false;
  await restart();
 }
 async function call(path,status=200,{method='GET',body,token=tokens[0],key}={}){
  const headers={'content-type':'application/json',...(token?{authorization:'Bearer '+token}:{}),...(key?{'Idempotency-Key':key}:{})};
  const response=await fetch(base+path,{method,headers,body:body===undefined?undefined:JSON.stringify(body)});
  const data=await response.json();
  assert.equal(response.status,status,method+' '+path+' '+JSON.stringify(data));
  assert.doesNotMatch(JSON.stringify(data),/private-database-secret|private-provider-secret|isolated-http-.*-token/);
  return {data,response};
 }
 async function request(key=randomUUID(),status=202,options={}){
  return call('/employees/EMP-0002/invitations',status,{method:'POST',body:{email:'employee@example.invalid'},key,...options});
 }
 const action=(id,name,status=200,options={})=>call('/employee-invitations/'+id+'/'+name,status,{method:'POST',body:{},...options});
 try{
  await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
  await pg.exec(readFileSync(new URL('../../supabase/initial_schema_reviewed.sql',import.meta.url),'utf8'));
  await pg.exec(`CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);
   CREATE TABLE employee_auth_link(auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id),employee_id char(8) NOT NULL UNIQUE REFERENCES employee(employee_id),created_at timestamptz NOT NULL DEFAULT now());
   INSERT INTO auth.users VALUES('${ids[0]}'),('${ids[1]}'),('${ids[2]}'),('${ids[3]}');
   INSERT INTO employee(employee_id,fname,lname,position,status) VALUES('EMP-0001','Manager','Fixture','Farm Manager','Active'),('EMP-0002','Recipient','Fixture','Farm Worker','Active'),('EMP-0003','Staff','Fixture','Farm Worker','Active');
   INSERT INTO employee_auth_link(auth_user_id,employee_id) VALUES('${ids[0]}','EMP-0001'),('${ids[3]}','EMP-0003');`);
  await pg.exec(readFileSync(new URL('../../supabase/proposals/employee_invitations.sql',import.meta.url),'utf8'));
  await t.test('capabilities and latest action contract are manager-only and safe when disabled',async()=>{
   await reset();assert.deepEqual((await call('/employee-invitations/capabilities')).data,{enabled:true});
   await call('/employee-invitations/capabilities',403,{token:tokens[3]});
   await call('/employees/EMP-0002/invitations',403,{token:tokens[3]});
   let state=(await call('/employees/EMP-0002/invitations')).data;
   assert.equal(state.invitation,null);assert.equal(state.can_request,true);
   await request();state=(await call('/employees/EMP-0002/invitations')).data;
   assert.equal(state.can_request,false);assert.equal(state.actions.retry,false);assert.equal(state.actions.revoke,true);
   assert.doesNotMatch(JSON.stringify(state),/employee@example.invalid|provider_user_id|normalized_email/);
   await restart(false);assert.deepEqual((await call('/employee-invitations/capabilities')).data,{enabled:false});
   await call('/employees/EMP-0002/invitations',404);
  });
  await t.test('recipient preflight validates identity and eligibility without creating links',async()=>{
   await reset();const id=(await request()).data.invitation.invitation_id;
   const path='/employee-invitations/'+id+'/acceptance';
   await call(path,401,{token:null});await call(path,403,{token:tokens[2]});
   confirmed=false;await call(path,403,{token:tokens[1]});confirmed=true;
   email='mismatch@example.invalid';await call(path,403,{token:tokens[1]});email='employee@example.invalid';
   assert.deepEqual((await call(path,200,{token:tokens[1]})).data,{invitation:{employee_id:'EMP-0002',state:'ready'}});
   assert.equal(Number((await pg.query("SELECT count(*) FROM employee_auth_link WHERE employee_id='EMP-0002'")).rows[0].count),0);
   await pg.query("UPDATE employee SET status='Inactive' WHERE employee_id='EMP-0002'");
   await call(path,409,{token:tokens[1]});
   await pg.query("UPDATE employee SET status='Active' WHERE employee_id='EMP-0002'");
   time+=3600001;await call(path,410,{token:tokens[1]});
  });
  await t.test('manager requests, safe status, idempotency and duplicate creation',async()=>{
   await reset();const key=randomUUID();
   const responses=await Promise.all(Array.from({length:5},()=>request(key)));
   assert.equal(sends,1);
   const id=responses[0].data.invitation.invitation_id;
   assert.equal(new Set(responses.map(r=>r.data.invitation.invitation_id)).size,1);
   assert.equal(responses[0].response.headers.get('location'),'/api/employee-invitations/'+id);
   const state=(await call('/employee-invitations/'+id)).data.invitation;
   assert.equal(state.state,'sent');assert.equal(Object.keys(state).length,4);
   assert.doesNotMatch(JSON.stringify(state),/employee@example.invalid|22222222/);
   await request(randomUUID(),409);
   await request(key,409,{body:{email:'changed@example.invalid'}});
  });
  await t.test('all manager operations deny staff and inactive managers',async()=>{
   await reset();const id=(await request()).data.invitation.invitation_id;
   for(const position of ['Farm Worker','Inventory Staff','Sales Staff','Accountant']){
    await pg.query("UPDATE employee SET position=$1 WHERE employee_id='EMP-0003'",[position]);
    await request(randomUUID(),403,{token:tokens[3]});
    await call('/employee-invitations/'+id,403,{token:tokens[3]});
    for(const name of ['revoke','retry','reconcile'])await action(id,name,403,{token:tokens[3]});
   }
   await pg.query("UPDATE employee SET status='Inactive' WHERE employee_id='EMP-0001'");
   await call('/employee-invitations/'+id,403);
   assert.equal(sends,1);
  });
  await t.test('missing sessions, malformed inputs and caller role data cannot start delivery',async()=>{
   await reset();
   await request(randomUUID(),401,{token:null});
   await request(randomUUID(),401,{token:'invalid-http-session-token'});
   await request('bad-idempotency',400);
   await request(randomUUID(),400,{body:{email:'bad'}});
   await request(randomUUID(),400,{body:{email:'employee@example.invalid',position:'Farm Manager'}});
   await call('/employees/BAD/invitations',400,{method:'POST',body:{email},key:randomUUID()});
   await call('/employee-invitations/not-a-uuid',400);
   assert.equal(sends,0);
  });
  await t.test('unlinked recipients can only accept their own confirmed matching identity',async()=>{
   await reset();const id=(await request()).data.invitation.invitation_id;
   for(const path of ['/users/me','/employees','/customers','/inventory','/dashboard'])
    await call(path,403,{token:tokens[1]});
   await action(id,'accept',401,{token:null});
   await action(id,'accept',403,{token:tokens[2]});
   confirmed=false;await action(id,'accept',403,{token:tokens[1]});confirmed=true;
   email='different@example.invalid';await action(id,'accept',403,{token:tokens[1]});email='employee@example.invalid';
   await action(id,'accept',400,{token:tokens[1],body:{position:'Farm Manager'}});
   const accepted=(await action(id,'accept',200,{token:tokens[1]})).data.invitation;
   assert.deepEqual(accepted,{employee_id:'EMP-0002',state:'accepted'});
   await action(id,'accept',409,{token:tokens[1]});
   const me=(await call('/users/me',200,{token:tokens[1]})).data.employee;
   assert.equal(me.employee_id,'EMP-0002');assert.equal(me.position,'Farm Worker');
   await call('/expenses',403,{token:tokens[1]});
   await call('/employees',403,{token:tokens[1]});
   await call('/inventory',200,{token:tokens[1]});
   assert.equal(Number((await pg.query("SELECT count(*) FROM employee_auth_link WHERE employee_id='EMP-0002'")).rows[0].count),1);
  });
  await t.test('expired, revoked and inactive employee invitations reject acceptance',async()=>{
   await reset();let id=(await request()).data.invitation.invitation_id;
   time+=3600001;await action(id,'accept',410,{token:tokens[1]});
   await reset();id=(await request()).data.invitation.invitation_id;
   await action(id,'revoke');await action(id,'accept',410,{token:tokens[1]});
   await reset();id=(await request()).data.invitation.invitation_id;
   await pg.query("UPDATE employee SET status='Inactive' WHERE employee_id='EMP-0002'");
   await action(id,'accept',409,{token:tokens[1]});
  });
  await t.test('conflicting mappings and failed acceptance roll back without unauthorized links',async()=>{
   await reset();const id=(await request()).data.invitation.invitation_id;
   await pg.query("DELETE FROM employee_auth_link WHERE employee_id='EMP-0003'");
   await pg.query("INSERT INTO employee_auth_link(auth_user_id,employee_id) VALUES($1,'EMP-0003')",[ids[1]]);
   await action(id,'accept',409,{token:tokens[1]});
   await pg.query("DELETE FROM employee_auth_link WHERE employee_id='EMP-0003'");
   failAcceptance=true;await action(id,'accept',503,{token:tokens[1]});failAcceptance=false;
   assert.equal(Number((await pg.query("SELECT count(*) FROM employee_auth_link WHERE employee_id='EMP-0002'")).rows[0].count),0);
   assert.equal((await call('/employee-invitations/'+id)).data.invitation.state,'sent');
   await action(id,'accept',200,{token:tokens[1]});
  });
  await t.test('retry/reconciliation cannot resend unknown outcomes or bypass attempt limits',async()=>{
   await reset();mode='unknown';let id=(await request()).data.invitation.invitation_id;
   await action(id,'retry',409);
   const reconciled=(await action(id,'reconcile',202)).data.invitation;
   assert.equal(reconciled.state,'reconcile');assert.equal(sends,1);
   await reset();mode='failed';id=(await request()).data.invitation.invitation_id;
   await action(id,'retry',202);await action(id,'retry',202);await action(id,'retry',409);
   assert.equal(sends,3);
  });
  await t.test('revoking and recreating cannot evade persisted daily delivery cap',async()=>{
   await reset();
   for(let i=0;i<3;i++){
    const id=(await request()).data.invitation.invitation_id;
    await action(id,'revoke');
   }
   await restart();
   const result=await request(randomUUID(),429);
   assert.equal(result.data.error.code,'INVITATION_RATE_LIMITED');
   assert.equal(result.response.headers.get('retry-after'),'86400');
   assert.equal(sends,3);
  });
  await t.test('disabled configuration blocks lifecycle routes and keeps existing employee login',async()=>{
   await reset();const id=(await request()).data.invitation.invitation_id;await restart(false);
   await action(id,'accept',404,{token:tokens[1]});
   await call('/employee-invitations/'+id,404);
   await request(randomUUID(),404);
   await call('/users/me');
   await call('/employee-invitations/'+id+'/accept/unexpected',403,{token:tokens[1]});
   assert.equal(sends,1);
  });
 }finally{if(server)await new Promise(r=>server.close(r));await pg.close();}
});
