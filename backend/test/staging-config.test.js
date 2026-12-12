import test from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {validateStagingConfig} from '../src/staging-config.js';
const env={EGGTRACK_ENVIRONMENT:'staging',STAGING_SUPABASE_REF:'abcdefghijklmnopqrst',PRODUCTION_SUPABASE_REF:'zyxwvutsrqponmlkjihg',
 SUPABASE_URL:'https://abcdefghijklmnopqrst.supabase.co',STAGING_FRONTEND_ORIGIN:'https://stage.example.invalid',
 DATABASE_URL:'postgresql://postgres.abcdefghijklmnopqrst:fixture@region.pooler.supabase.com:5432/postgres',SUPABASE_PUBLISHABLE_KEY:'fixture-public'};
test('local configuration is preserved; staging is fail-closed pending reviewed runtime',()=>{
 assert.doesNotThrow(()=>validateStagingConfig({}));
 assert.throws(()=>validateStagingConfig(env),/Staging runtime is not enabled/);
 for(const patch of [{PRODUCTION_SUPABASE_REF:env.STAGING_SUPABASE_REF},{SUPABASE_URL:'https://zyxwvutsrqponmlkjihg.supabase.co'},
  {DATABASE_URL:'postgresql://postgres.zyxwvutsrqponmlkjihg:fixture@region.pooler.supabase.com:5432/postgres'},
  {STAGING_FRONTEND_ORIGIN:'http://localhost:5173'},{SUPABASE_PUBLISHABLE_KEY:''}])
  assert.throws(()=>validateStagingConfig({...env,...patch}));
});
test('staging startup fails before listening with missing configuration without exposing secrets',()=>{
 const result=spawnSync(process.execPath,['src/server.js'],{cwd:new URL('../',import.meta.url),env:{PATH:process.env.PATH,EGGTRACK_ENVIRONMENT:'staging'},encoding:'utf8'});
 assert.equal(result.status,1);assert.match(result.stderr,/Staging requires distinct/);assert.doesNotMatch(result.stderr,/postgresql:\/\//);
});
