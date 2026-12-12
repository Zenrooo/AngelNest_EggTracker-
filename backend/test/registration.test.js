import test from 'node:test';
import assert from 'node:assert/strict';
import {createFinalApp} from '../src/final-api.js';
import {createRegistrationIdentityAdapter} from '../src/registration-admin.js';
const id='11111111-1111-4111-8111-111111111111';
async function serve(app,work){const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));try{await work('http://127.0.0.1:'+server.address().port+'/api');}finally{await new Promise(r=>server.close(r));}}
test('registration is disabled by default without database, Auth or provider operations',async()=>{
 const db={query:()=>assert.fail('Unexpected read'),write:()=>assert.fail('Unexpected write')},auth={getUser:()=>assert.fail('Unexpected auth')};
 await serve(createFinalApp(db,auth),async base=>{
  assert.deepEqual(await(await fetch(base+'/registration/capabilities')).json(),{enabled:false});
  for(const [path,method]of [['/registration-requests','POST'],['/registration-requests/me','GET'],['/employee-registrations','GET'],['/employee-registrations/'+id+'/approve','POST']])assert.equal((await fetch(base+path,{method})).status,404);
 });
 assert.throws(()=>createFinalApp(db,auth,{registrations:{enabled:true}}));
 assert.throws(()=>createFinalApp(db,auth,{registrations:{enabled:'true'}}));
});
test('registration routes require sessions, exact bodies and bounded JSON',async()=>{
 const app=createFinalApp({write:()=>assert.fail('Unexpected write')},{getUser:async()=>({data:{user:{id,email:'fixture@example.invalid',email_confirmed_at:'2026-12-11'}}})},{registrations:{enabled:true,identityProvider:{lookup(){}}}});
 await serve(app,async base=>{
  const path='/employee-registrations/'+id+'/reject';
  assert.equal((await fetch(base+path,{method:'POST'})).status,401);
  const headers={authorization:'Bearer isolated-registration-fixture-token','content-type':'application/json'};
  for(const body of ['{"role":"Farm Manager"}','null','[]','{'])assert.equal((await fetch(base+path,{method:'POST',headers,body})).status,400);
  assert.equal((await fetch(base+path,{method:'POST',headers,body:JSON.stringify({text:'x'.repeat(5000)})})).status,413);
  assert.equal((await fetch(base+path,{method:'POST',headers:{...headers,'content-type':'text/plain'},body:'{}'})).status,415);
 });
});
test('registration identity adapter is read-only, bounded and strips private provider data',async()=>{
 const calls=[];const adapter=createRegistrationIdentityAdapter({getUserById:async value=>{calls.push(value);return {data:{user:{id,email:'fixture@example.invalid',email_confirmed_at:'2026-12-11',password:'private-fixture'}}};}});
 assert.deepEqual(await adapter.lookup(id),{id,email:'fixture@example.invalid',email_confirmed_at:'2026-12-11'});assert.deepEqual(calls,[id]);
 assert.equal(await adapter.lookup('bad'),null);
 for(const getUserById of [async()=>({error:{status:500,message:'private'}}),async()=>{throw Error('private');},()=>new Promise(()=>{})])await assert.rejects(createRegistrationIdentityAdapter({getUserById},{timeoutMs:5}).lookup(id),{message:'Identity lookup unavailable'});
 assert.equal(await createRegistrationIdentityAdapter({getUserById:async()=>({error:{status:404}})}).lookup(id),null);
});
