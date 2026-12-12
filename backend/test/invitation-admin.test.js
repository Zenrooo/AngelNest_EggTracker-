import test from 'node:test';
import assert from 'node:assert/strict';
import {createInvitationAdminAdapter} from '../src/invitation-admin.js';

const id='22222222-2222-4222-8222-222222222222';
test('invitation admin adapter accepts only fixed HTTPS callbacks and explicit server dependencies',()=>{
 const admin={inviteUserByEmail(){},getUserById(){}};
 for(const redirectTo of ['http://example.invalid/accept','https://user:secret@example.invalid/accept','https://example.invalid/#token'])
  assert.throws(()=>createInvitationAdminAdapter(admin,{redirectTo}));
 assert.throws(()=>createInvitationAdminAdapter({}, {redirectTo:'https://example.invalid/accept'}));
 assert.throws(()=>createInvitationAdminAdapter(admin,{redirectTo:'http://127.0.0.1:5173/invite/accept'}));
 assert.doesNotThrow(()=>createInvitationAdminAdapter(admin,{redirectTo:'http://127.0.0.1:5173/invite/accept',allowLocal:true}));
 assert.throws(()=>createInvitationAdminAdapter(admin,{redirectTo:'http://example.invalid/invite/accept',allowLocal:true}));
 assert.throws(()=>createInvitationAdminAdapter(admin,{redirectTo:'https://example.invalid/accept?redirect=https://other.invalid'}));
});
test('adapter forwards only email and trusted callback and strips provider details',async()=>{
 const calls=[];
 const adapter=createInvitationAdminAdapter({
  async inviteUserByEmail(...args){calls.push(args);return {data:{user:{id,secret:'never return'}}};},
  async getUserById(){return {data:{user:{id,email:'employee@example.invalid',email_confirmed_at:'2026-12-11T00:00:00Z',secret:'never return'}}};},
 },{redirectTo:'https://example.invalid/accept'});
 assert.deepEqual(await adapter.send('employee@example.invalid'),{kind:'sent',userId:id});
 assert.deepEqual(calls,[['employee@example.invalid',{redirectTo:'https://example.invalid/accept'}]]);
 await adapter.send('employee@example.invalid',{invitationId:id});
 assert.equal(calls[1][1].redirectTo,'https://example.invalid/accept?invitation_id='+id);
 assert.deepEqual(await adapter.send('employee@example.invalid',{invitationId:'bad'}),{kind:'not_sent'});
 assert.equal(calls.length,2);
 assert.deepEqual(await adapter.lookup(id),{id,email:'employee@example.invalid',confirmed:true});
});
test('timeouts, provider errors and malformed results require reconciliation with safe output',async()=>{
 for(const inviteUserByEmail of [async()=>{throw new Error('secret');},async()=>({error:{code:'email_exists',message:'private account'}}),async()=>({data:{user:{id:'bad'}}}),()=>new Promise(()=>{})]){
  const adapter=createInvitationAdminAdapter({inviteUserByEmail,getUserById:async()=>({error:{message:'private'}})},{redirectTo:'https://example.invalid/accept',timeoutMs:5});
  assert.deepEqual(await adapter.send('employee@example.invalid'),{kind:'unknown'});
  assert.equal(await adapter.lookup(id),null);
 }
});

