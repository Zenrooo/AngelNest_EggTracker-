import test from 'node:test';
import assert from 'node:assert/strict';
import {createFinalApp} from '../src/final-api.js';

const id='11111111-1111-4111-8111-111111111111';
const headers={authorization:'Bearer isolated-http-fixture-token','content-type':'application/json'};
const admin={send:async()=>assert.fail('Unexpected delivery'),lookup:async()=>null};
async function serve(app,run){
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 try{await run('http://127.0.0.1:'+server.address().port+'/api');}
 finally{await new Promise(r=>server.close(r));}
}
test('invitation HTTP feature defaults off without database or authentication calls',async()=>{
 const db={query:()=>assert.fail('Unexpected read'),write:()=>assert.fail('Unexpected write')};
 const auth={getUser:()=>assert.fail('Unexpected verification')};
 await serve(createFinalApp(db,auth),async base=>{
  for(const [path,method]of [['/employees/EMP-0002/invitations','POST'],['/employee-invitations/'+id,'GET'],...['accept','retry','reconcile','revoke'].map(action=>['/employee-invitations/'+id+'/'+action,'POST'])]){
   const response=await fetch(base+path,{method,headers,body:method==='POST'?'{}':undefined});
   assert.equal(response.status,404);
  }
  assert.equal((await fetch(base+'/health')).status,200);
 });
});
test('feature activation requires an explicit boolean and explicit administration dependency',()=>{
 const db={write(){}},auth={getUser(){}};
 assert.throws(()=>createFinalApp(db,auth,{invitations:{enabled:'true',admin}}));
 assert.throws(()=>createFinalApp(db,auth,{invitations:{enabled:true}}));
});
test('enabled invitation routes require sessions and bounded empty action bodies',async()=>{
 const db={query:()=>assert.fail('Unexpected read'),write:()=>assert.fail('Unexpected write')};
 const auth={getUser:async()=>({data:{user:{id}}})};
 await serve(createFinalApp(db,auth,{invitations:{enabled:true,admin}}),async base=>{
  const path='/employee-invitations/'+id+'/accept';
  assert.equal((await fetch(base+path,{method:'POST',headers:{'content-type':'application/json'},body:'{}'})).status,401);
  for(const body of ['{"role":"Farm Manager"}','{"employee_id":"EMP-0001"}','[]','null']){
   assert.equal((await fetch(base+path,{method:'POST',headers,body})).status,400);
  }
  assert.equal((await fetch(base+path,{method:'POST',headers,body:'{'})).status,400);
  assert.equal((await fetch(base+path,{method:'POST',headers,body:JSON.stringify({text:'x'.repeat(9000)})})).status,413);
  assert.equal((await fetch(base+path,{method:'POST',headers:{...headers,'content-type':'text/plain'},body:'{}'})).status,415);
  assert.equal((await fetch(base+path+'?token=unsupported',{method:'POST',headers,body:'{}'})).status,400);
 });
});
test('session verification failures return safe JSON without provider details',async()=>{
 for(const getUser of [async()=>{throw new Error('private-secret');},async()=>({error:{status:401,message:'private-secret'}})]){
  await serve(createFinalApp({write(){}},{getUser},{invitations:{enabled:true,admin}}),async base=>{
   const response=await fetch(base+'/employee-invitations/'+id+'/accept',{method:'POST',headers,body:'{}'});
   assert.ok([401,503].includes(response.status));
   assert.doesNotMatch(await response.text(),/private-secret|isolated-http-fixture-token/);
  });
 }
});
