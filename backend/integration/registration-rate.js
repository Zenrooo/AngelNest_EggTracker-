import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {createRegistrationRateStore} from '../src/registration-rate-store.js';
import {createFinalApp} from '../src/final-api.js';
const require=createRequire(import.meta.url),{PGlite}=require('../../.tmp/pg-qa/node_modules/@electric-sql/pglite');
const user='11111111-1111-4111-8111-111111111111',token='isolated-fixture-bearer-token-for-limiter';
test('shared rate limiter coordinates two actual application instances and fails closed',async()=>{
 const pg=new PGlite();let first,second;
 try{
  await pg.exec(`CREATE ROLE anon;CREATE ROLE authenticated;CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);INSERT INTO auth.users VALUES('${user}');`);
  await pg.exec(readFileSync(new URL('../../supabase/proposals/registration_rate_limit.sql',import.meta.url),'utf8'));
  const db={query:(s,v)=>pg.query(s,v),write:fn=>pg.transaction(fn)};
  const store=createRegistrationRateStore(db);
  const auth={getUser:async()=>({data:{user:{id:user,email:'fixture@example.invalid',email_confirmed_at:'2026-12-11'}}})};
  const options={registrations:{enabled:true,identityProvider:{lookup(){}},rateStore:store,requireSharedRateStore:true}};
  first=createFinalApp(db,auth,options).listen(0,'127.0.0.1');second=createFinalApp(db,auth,options).listen(0,'127.0.0.1');
  await Promise.all([first,second].map(s=>new Promise(r=>s.once('listening',r))));
  // Invalid body prevents domain writes but consumes the authenticated request quota.
  const call=server=>fetch('http://127.0.0.1:'+server.address().port+'/api/registration-requests',{method:'POST',headers:{'content-type':'application/json',authorization:'Bearer '+token},body:'{}'});
  const responses=[];for(let i=0;i<6;i++)responses.push(await call(i%2?second:first));
  assert.deepEqual(responses.map(r=>r.status),[400,400,400,400,400,429]);assert.ok(Number(responses[5].headers.get('retry-after'))>0);
  await pg.query("UPDATE registration_rate_limit SET window_start=now()-interval '16 minutes'");assert.equal((await call(first)).status,400);
  await pg.exec('DROP TABLE registration_rate_limit');assert.equal((await call(second)).status,503);
  assert.throws(()=>createFinalApp(db,auth,{registrations:{enabled:true,identityProvider:{lookup(){}},requireSharedRateStore:true}}),/shared rate-limit/);
 }finally{if(first)await new Promise(r=>first.close(r));if(second)await new Promise(r=>second.close(r));await pg.close();}
});
