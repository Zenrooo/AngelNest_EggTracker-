import test from 'node:test';
import assert from 'node:assert/strict';
import {createFinalApp} from '../src/final-api.js';

test('employee administration validates profiles and denies staff before writing',async()=>{
 let role='Farm Manager',writes=0;
 const db={
  query:async()=>({rows:[{employee_id:'EMP-0001',position:role,status:'Active'}]}),
  write:async()=>{writes++;assert.fail('Unexpected write');},
 };
 const server=createFinalApp(db,{getUser:async()=>({data:{user:{id:'fixture'}}})}).listen(0,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port+'/api';
 const headers={authorization:'Bearer employee-unit-fixture-token','content-type':'application/json'};
 try{
  for(const body of [{},{position:'Production Staff'},{fname:''},{fname:'x'.repeat(21)},{contact_no:9000000000},{employee_id:'EMP-0002'},{role:'Farm Manager'}]){
   assert.equal((await fetch(base+'/employees/EMP-0002',{method:'PATCH',headers,body:JSON.stringify(body)})).status,400);
  }
  assert.equal((await fetch(base+'/employees/EMP-0001',{method:'PATCH',headers,body:'{"status":"Inactive"}'})).status,409);
  assert.equal((await fetch(base+'/users/EMP-0001',{method:'PATCH',headers,body:'{"position":"Accountant"}'})).status,409);
  for(const denied of ['Farm Worker','Inventory Staff','Sales Staff','Accountant']){
   role=denied;
   for(const [path,method]of [['/employees','POST'],['/employees/EMP-0002','PATCH'],['/users/EMP-0002','GET']]){
    assert.equal((await fetch(base+path,{method,headers,body:method==='GET'?undefined:'{}'})).status,403);
   }
  }
  assert.equal(writes,0);
 }finally{await new Promise(r=>server.close(r));}
});

test('employee correction binds only supplied fields and rechecks the manager inside the transaction',async()=>{
 const calls=[];
 const actor={employee_id:'EMP-0001',position:'Farm Manager',status:'Active'};
 const db={
  query:async()=>({rows:[actor]}),
  write:async fn=>fn({query:async(sql,values)=>{
   calls.push({sql,values});
   if(sql.includes('FOR SHARE'))return {rows:[actor]};
   if(sql.startsWith('UPDATE'))return {rows:[{employee_id:'EMP-0002',fname:'José',position:'Farm Worker',status:'Active'}]};
   return {rows:[]};
  }}),
 };
 const server=createFinalApp(db,{getUser:async()=>({data:{user:{id:'fixture'}}})}).listen(0,'127.0.0.1');
 await new Promise(r=>server.once('listening',r));
 try{
  const response=await fetch('http://127.0.0.1:'+server.address().port+'/api/employees/EMP-0002',{method:'PATCH',headers:{authorization:'Bearer employee-unit-fixture-token','content-type':'application/json'},body:'{"fname":" José "}'});
  assert.equal(response.status,200);
  assert.equal((await response.json()).user.fname,'José');
  assert.match(calls[0].sql,/pg_advisory_xact_lock/);
  assert.match(calls[1].sql,/FOR SHARE/);
  assert.deepEqual(calls[2].values,['EMP-0002','José']);
  assert.match(calls[2].sql,/SET fname=\$2 WHERE employee_id=\$1/);
 }finally{await new Promise(r=>server.close(r));}
});

