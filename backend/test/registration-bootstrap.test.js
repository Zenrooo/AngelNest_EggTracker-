import test from 'node:test';
import assert from 'node:assert/strict';
import {registrationOptions} from '../src/registration-bootstrap.js';
test('normal startup wires a shared limiter and server-only identity adapter only when enabled',()=>{
 assert.deepEqual(registrationOptions({},{}),{enabled:false});
 assert.throws(()=>registrationOptions({EGGTRACK_REGISTRATION_ENABLED:'true'},{}),/secret key/);
 let options;
 const config=registrationOptions({EGGTRACK_REGISTRATION_ENABLED:'true',SUPABASE_URL:'https://fixture.example.invalid',SUPABASE_SECRET_KEY:'fixture'},
  {write(){}},(_url,_key,settings)=>{options=settings;return {auth:{admin:{getUserById(){}}}};});
 assert.equal(config.requireSharedRateStore,true);assert.equal(typeof config.rateStore.consume,'function');assert.equal(typeof config.identityProvider.lookup,'function');
 assert.deepEqual(options.auth,{persistSession:false,autoRefreshToken:false,detectSessionInUrl:false});
});
