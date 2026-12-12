import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {MongoClient} from 'mongodb';
import {createNosqlDatabase,definitions} from '../src/nosql.js';
import {createFinalApp} from '../src/final-api.js';
test('NoSQL HTTP CRUD against explicitly isolated disposable MongoDB',async()=>{
 const dbname='eggtrack_test_'+randomUUID().replaceAll('-','');const client=new MongoClient('mongodb://127.0.0.1:27017',{serverSelectionTimeoutMS:3000});let server,service;
 try{
  await client.connect();const db=client.db(dbname);
  for(const [name,def] of Object.entries(definitions)){await db.createCollection(name);await db.collection(name).createIndex({[def.id]:1},{unique:true});}
  service=createNosqlDatabase({MONGODB_ENABLED:'true',MONGODB_URI:'mongodb://127.0.0.1:27017',MONGODB_DB_NAME:dbname});
  const app=createFinalApp({query:async(_sql,values)=>({rows:[{employee_id:'EMP-0001',position:values?.[0]==='staff'?'Farm Worker':'Farm Manager',status:'Active'}]})},{getUser:async token=>token==='test-manager-token-123456789'?{data:{user:{id:'fixture'}}}:token==='test-worker-token-1234567890'?{data:{user:{id:'staff'}}}:{error:{status:401}}},{nosql:service});
  server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port+'/api/nosql';
  const call=async(path,method='GET',body,auth=true)=>fetch(base+path,{method,headers:{'content-type':'application/json',...(auth?{authorization:'Bearer test-manager-token-123456789'}:{})},body:body===undefined?undefined:JSON.stringify(body)});
  assert.equal((await call('/status','GET',undefined,false)).status,401);assert.equal((await call('/status')).status,200);
  assert.equal((await fetch(base+'/status',{headers:{authorization:'Bearer test-worker-token-1234567890'}})).status,403);
  assert.equal((await(await call('/collections')).json()).collections.length,6);
  const data={Customer_ID:'CUS-QA',Customer_Name:'Fixture',Contact_No:'09123456789'};
  let response=await call('/collections/customers/documents','POST',data);assert.equal(response.status,201);const id=(await response.json()).document._id;
  assert.equal((await call('/collections/customers/documents','POST',data)).status,409);
  assert.equal((await call('/collections/customers/documents','POST',{...data,Customer_Name:{$ne:''}})).status,400);
  assert.equal((await call('/collections/admin/documents')).status,404);
  assert.equal((await call('/collections/customers/documents/notid')).status,400);
  assert.equal((await(await call('/collections/customers/documents?page=1&limit=1')).json()).total,1);
  assert.equal((await(await call('/collections/customers/documents?search=.*')).json()).total,0);
  assert.equal((await call('/collections/customers/documents/'+id,'PATCH',{Customer_Name:'Changed'})).status,200);
  assert.equal((await(await call('/collections/customers/documents/'+id)).json()).document.Customer_Name,'Changed');
  assert.equal((await call('/collections/customers/documents/'+id,'DELETE')).status,204);
  const original=await db.collection('customers').insertOne(data);assert.equal((await call('/collections/customers/documents/'+original.insertedId,'DELETE')).status,409);
  assert.equal((await call('/collections/customers/documents/'+original.insertedId,'PATCH',{Customer_Name:'Changed'})).status,409);
  for(const [name,def] of Object.entries(definitions)){
    if(name==='customers')continue;
    const body={};for(const key of def.strings)body[key]='fixture';for(const key of def.dates||[])body[key]='2026-12-12';for(const key of def.numbers||[])body[key]=1;
    const created=await call('/collections/'+name+'/documents','POST',body);assert.equal(created.status,201,name);
    const doc=(await created.json()).document;assert.equal((await call('/collections/'+name+'/documents/'+doc._id)).status,200);
    assert.equal((await call('/collections/'+name+'/documents/'+doc._id,'DELETE')).status,204);
  }
 }finally{if(server)await new Promise(r=>server.close(r));await service?.close();if(client.topology?.isConnected())await client.db(dbname).dropDatabase();await client.close();}
});
test('MongoDB outage is isolated from ordinary API health and produces a safe error',async()=>{
 const service=createNosqlDatabase({MONGODB_ENABLED:'true',MONGODB_URI:'mongodb://127.0.0.1:1',MONGODB_DB_NAME:'eggtrack_test_unavailable'});
 const app=createFinalApp({query:async()=>({rows:[{employee_id:'EMP-0001',position:'Farm Manager',status:'Active'}]})},{getUser:async()=>({data:{user:{id:'fixture'}}})},{nosql:service});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 try{const base='http://127.0.0.1:'+server.address().port;
  assert.equal((await fetch(base+'/api/health')).status,200);
  const response=await fetch(base+'/api/nosql/status',{headers:{authorization:'Bearer test-manager-token-123456789'}});
  assert.equal(response.status,503);assert.equal((await response.json()).status,'unavailable');
  assert.equal((await fetch(base+'/api/health')).status,200);
 }finally{await new Promise(r=>server.close(r));await service.close();}
});
