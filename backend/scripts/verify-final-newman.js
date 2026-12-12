import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { loadEnvironment,projectRoot } from '../src/env.js';
import { createFinalApp,finalDatabase,supabaseAuth } from '../src/final-api.js';
const require=createRequire(import.meta.url);
const newman=require('../../.tmp/newman/node_modules/newman');
const env=loadEnvironment();
const db=finalDatabase(env,projectRoot);
const server=createFinalApp(db,supabaseAuth(env)).listen(0,'127.0.0.1');
await new Promise(resolve=>server.once('listening',resolve));
const token=env.EGGTRACK_ACCESS_TOKEN;
const collection=token ? JSON.parse(readFileSync(new URL('../../docs/EggTrack_Final_API.postman_collection.json',import.meta.url))) : {
  info:{name:'Final API unauthenticated access checks',schema:'https://schema.getpostman.com/json/collection/v2.1.0/collection.json'},
  item:['health','egg-sizes','users','eggs','orders','sales','trays','expenses'].map(path=>({
    name:'GET '+path,request:{method:'GET',url:'{{baseUrl}}/api/'+path},
    event:[{listen:'test',script:{exec:[`pm.test('Expected status',()=>pm.response.to.have.status(${path==='health'?200:401}));`]}}],
  })),
};
try {
  const report=await new Promise((resolve,reject)=>newman.run({collection,reporters:[],timeoutRequest:15000,timeoutScript:5000,bail:true,
    environment:{values:[{key:'baseUrl',value:'http://127.0.0.1:'+server.address().port},{key:'accessToken',value:token||''}]}
  },(err,result)=>err?reject(err):resolve(result)));
  console.log(JSON.stringify({mode:token?'authenticated persistent expense sequence':'unauthenticated access checks only',
    requests:report.run.stats.requests.total,assertions:report.run.stats.assertions.total,failures:report.run.failures.length,
    statuses:report.run.executions.map(e=>({name:e.item.name,status:e.response?.code}))}));
  if(report.run.failures.length)process.exitCode=1;
} catch { console.error('Newman run failed. Raw request and environment data were not logged.');process.exitCode=1; }
finally { await new Promise(resolve=>server.close(resolve));await db.close(); }
