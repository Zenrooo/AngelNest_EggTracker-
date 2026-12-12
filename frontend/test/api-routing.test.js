import test from 'node:test';
import assert from 'node:assert/strict';
import {resolveApiBase} from '../src/api-base.js';
import {createApiClient} from '../src/api.js';
import {registrationCapability} from '../src/registrations.js';
test('API base is local by default and staging requires a safe explicit HTTPS origin',()=>{
 assert.equal(resolveApiBase('',false),'');
 assert.equal(resolveApiBase('https://eggtrack-api.example.test',true),'https://eggtrack-api.example.test');
 for(const value of ['', 'http://eggtrack-api.example.test','https://localhost','https://127.0.0.1','https://user:pass@example.test','https://example.test/api','https://example.test?x=1','bad'])assert.throws(()=>resolveApiBase(value,true));
});
test('frontend requests use local proxy or configured hosted API origin',async()=>{
 const calls=[],getSession=async()=>({data:{session:{access_token:'fixture'}}}),fetcher=async url=>{calls.push(url);return new Response('{}');};
 await createApiClient({getSession,fetcher,base:''})('/users/me');
 await createApiClient({getSession,fetcher,base:'https://eggtrack-api.example.test'})('/users/me');
 assert.deepEqual(calls,['/api/users/me','https://eggtrack-api.example.test/api/users/me']);
 await registrationCapability(async url=>{calls.push(url);return {ok:true,json:async()=>({enabled:true})};},'https://eggtrack-api.example.test');
 assert.equal(calls[2],'https://eggtrack-api.example.test/api/registration/capabilities');
});
