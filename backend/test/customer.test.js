import test from 'node:test';
import assert from 'node:assert/strict';
import {createFinalApp} from '../src/final-api.js';

test('customer validation and permissions prevent unintended queries or writes',async()=>{
  let role='Farm Manager',reads=0,writes=0;
  const db={
    query:async sql=>{
      if(sql.includes('employee_auth_link'))return {rows:[{employee_id:'EMP-0001',position:role,status:'Active'}]};
      reads++;return {rows:[]};
    },
    write:async()=>{writes++;assert.fail('Unexpected write');},
  };
  const app=createFinalApp(db,{getUser:async()=>({data:{user:{id:'fixture'}}})});
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port+'/api/customers';
  const headers={authorization:'Bearer isolated-test-identity-only','content-type':'application/json'};
  try{
    for(const body of [{},{customer_name:' '},{customer_name:'x'.repeat(51)},{customer_name:'Test',customer_id:'CUS-9999'},{customer_name:'Test',contact_no:'123'},{customer_name:'Test',position:'Farm Manager'}]){
      assert.equal((await fetch(base,{method:'POST',headers,body:JSON.stringify(body)})).status,400);
    }
    assert.equal((await fetch(base+'?search=')).status,401);
    for(const query of ['?search=','?search=a&search=b','?search='+('x'.repeat(51))])
      assert.equal((await fetch(base+query,{headers})).status,400);
    for(const denied of ['Accountant','Inventory Staff','Farm Worker']){
      role=denied;
      assert.equal((await fetch(base+'/CUS-0001',{headers})).status,403);
      assert.equal((await fetch(base,{method:'POST',headers,body:'{"customer_name":"Test"}'})).status,403);
      assert.equal((await fetch(base+'/CUS-0001',{method:'PATCH',headers,body:'{"contact_no":null}'})).status,403);
    }
    assert.equal(reads,0);assert.equal(writes,0);
    role='Accountant';
    const response=await fetch(base,{headers});
    assert.equal(response.status,200);
    assert.deepEqual(await response.json(),{customers:[]});
  }finally{await new Promise(resolve=>server.close(resolve));}
});

