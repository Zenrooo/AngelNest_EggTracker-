import test from 'node:test';
import assert from 'node:assert/strict';
import {inspectStagingConfig,validateStagingConfig} from '../src/staging-config.js';
import {createFinalApp} from '../src/final-api.js';
const config={EGGTRACK_ENVIRONMENT:'staging',STAGING_SUPABASE_REF:'abcdefghijklmnopqrst',PRODUCTION_SUPABASE_REF:'zyxwvutsrqponmlkjihg',SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',STAGING_FRONTEND_ORIGIN:'https://stage.example.invalid',DATABASE_URL:'postgresql://postgres.abcdefghijklmnopqrst:fixture@region.pooler.supabase.com:5432/postgres',SUPABASE_PUBLISHABLE_KEY:'fixture-public'};
test('fixture config inspection and isolated app health do not bypass the real startup guard',async()=>{
 assert.doesNotThrow(()=>inspectStagingConfig(config));
 assert.throws(()=>validateStagingConfig(config),/Staging runtime is not enabled/);
 const app=createFinalApp({query:()=>{throw Error('unexpected fixture query');},write:()=>{throw Error('unexpected fixture write');}},{getUser:()=>{throw Error('unexpected fixture auth');}});
 const server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 try{
  const base='http://127.0.0.1:'+server.address().port;
  assert.equal((await fetch(base+'/api/health')).status,200);
  assert.deepEqual(await(await fetch(base+'/api/registration/capabilities')).json(),{enabled:false});
 }finally{await new Promise(r=>server.close(r));}
});
