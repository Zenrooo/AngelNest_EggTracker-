import test from 'node:test';
import assert from 'node:assert/strict';
import {registrationErrors,registrationCapability} from '../src/registrations.js';
import {captureRegistrationCallback} from '../src/registration-callback.js';
const valid={fname:'Ana',lname:'Dela Cruz',email:'ana@example.invalid',password:'fixture-password',confirmation:'fixture-password'};
test('registration validates names, email and confirmation without role or employee choices',()=>{
 assert.deepEqual(registrationErrors(valid),{});
 for(const field of ['fname','lname'])for(const value of ['', ' '.repeat(3),'x'.repeat(21),'bad\nname'])assert.ok(registrationErrors({...valid,[field]:value})[field]);
 assert.ok(registrationErrors({...valid,email:'bad'}).email);
 assert.ok(registrationErrors({...valid,password:'short',confirmation:'short'}).confirmation);
 assert.ok(registrationErrors({...valid,confirmation:'different'}).confirmation);
});
test('registration availability requires explicit backend enablement and fails closed',async()=>{
 for(const enabled of [false,undefined,'true'])assert.equal(await registrationCapability(async()=>({ok:true,json:async()=>({enabled})})),false);
 assert.equal(await registrationCapability(async()=>({ok:true,json:async()=>({enabled:true})})),true);
 assert.equal(await registrationCapability(async()=>{throw Error('fixture');}),false);
});
test('signup callback scrubs tokens and accepts only the signup session type',()=>{
 let clean;
 assert.deepEqual(captureRegistrationCallback('https://example.invalid/register/confirm#type=signup&access_token=fixture&refresh_token=refresh',p=>clean=p),{tokens:{access_token:'fixture',refresh_token:'refresh'}});
 assert.equal(clean,'/register/confirm');
 for(const suffix of ['#type=invite&access_token=a&refresh_token=b','#error=expired','#access_token=a','?code=c#type=signup&access_token=a&refresh_token=b','#type=signup&type=signup&access_token=a&refresh_token=b'])assert.equal(captureRegistrationCallback('https://example.invalid/register/confirm'+suffix,()=>{}).error,true);
 assert.deepEqual(captureRegistrationCallback('https://example.invalid/register/confirm?code=fixture',()=>{}),{code:'fixture'});
});
