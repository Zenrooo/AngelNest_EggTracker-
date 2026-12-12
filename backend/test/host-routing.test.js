import test from 'node:test';
import assert from 'node:assert/strict';
import {createFinalApp} from '../src/final-api.js';
import {routingConfig} from '../src/host-routing.js';
const origin='https://eggtrack-staging.example.test';
test('host routing validates staging allowlist and local bind',()=>{
 assert.deepEqual(routingConfig({}),{host:'127.0.0.1',origins:[]});
 assert.deepEqual(routingConfig({EGGTRACK_ENVIRONMENT:'staging',CORS_ALLOWED_ORIGINS:origin}),{host:'0.0.0.0',origins:[origin]});
 for(const raw of ['', '*','http://example.test','https://example.test/path','https://localhost'])assert.throws(()=>routingConfig({EGGTRACK_ENVIRONMENT:'staging',CORS_ALLOWED_ORIGINS:raw}));
 assert.throws(()=>routingConfig({HOST:'example.test'}));
});
test('separate staging origin receives strict CORS and preflight while protected routes stay protected',async()=>{
 const db={query:()=>{throw Error('unexpected query');}},auth={getUser:()=>{throw Error('unexpected auth');}};
 const server=createFinalApp(db,auth,{corsOrigins:[origin]}).listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 try{
  const base='http://127.0.0.1:'+server.address().port;
  let response=await fetch(base+'/api/health');assert.equal(response.status,200);
  response=await fetch(base+'/api/health',{headers:{Origin:origin}});assert.equal(response.status,200);assert.equal(response.headers.get('access-control-allow-origin'),origin);assert.match(response.headers.get('vary'),/Origin/);
  response=await fetch(base+'/api/health',{headers:{Origin:'https://evil.example.test'}});assert.equal(response.status,403);assert.equal(response.headers.get('access-control-allow-origin'),null);
  response=await fetch(base+'/api/users/me',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'authorization,content-type'}});assert.equal(response.status,204);assert.match(response.headers.get('access-control-allow-headers'),/Authorization/);
  response=await fetch(base+'/api/users/me',{method:'OPTIONS',headers:{Origin:origin,'Access-Control-Request-Method':'GET','Access-Control-Request-Headers':'x-secret'}});assert.equal(response.status,403);
  response=await fetch(base+'/api/users/me',{headers:{Origin:origin}});assert.equal(response.status,401);
 }finally{await new Promise(r=>server.close(r));}
});
