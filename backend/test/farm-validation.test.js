// Test-only identity fixture; no Supabase or production data is replaced at runtime.
import test from 'node:test';
import assert from 'node:assert/strict';
import {createFinalApp} from '../src/final-api.js';
const date=()=>new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
test('stock writes reject invalid units, dates, duplicate sizes, price overrides and unauthorized roles before writes',async()=>{
  let writes=0;
  let role='Farm Manager';
  const db={query:async()=>({rows:[{employee_id:'EMP-0001',position:role,status:'Active'}]}),write:async()=>{writes++;throw new Error('Unexpected write');}};
  const app=createFinalApp(db,{getUser:async()=>({data:{user:{id:'fixture'}}})});
  const server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  const headers={authorization:'Bearer unit-test-identity-not-a-real-token','content-type':'application/json'};
  try {
    for(const body of [
      {production_date:date(),lines:[{size_id:'SZ01',quantity:0}]},
      {production_date:date(),lines:[{size_id:'SZ01',quantity:1.5}]},
      {production_date:'1900-01-01',lines:[{size_id:'SZ01',quantity:1}]},
      {production_date:date(),lines:[{size_id:'SZ01',quantity:1},{size_id:'SZ01',quantity:1}]},
      {production_date:date(),lines:[{size_id:'SZ01',quantity:1}],employee_id:'EMP-9999'}
    ])assert.equal((await fetch(base+'/api/eggs',{method:'POST',headers,body:JSON.stringify(body)})).status,400);
    assert.equal((await fetch(base+'/api/sales',{method:'POST',headers,body:JSON.stringify({sale_date:date(),sale_type:'Walk-in',lines:[{size_id:'SZ01',quantity:1}],total_amount:'0.01'})})).status,400);
    role='Farm Worker';
    assert.equal((await fetch(base+'/api/sales',{method:'POST',headers,body:'{}'})).status,403);
    assert.equal((await fetch(base+'/api/eggs/PRD-000001',{method:'DELETE',headers})).status,403);
    assert.equal(writes,0);
  }finally{await new Promise(resolve=>server.close(resolve));}
});
