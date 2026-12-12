import test from 'node:test';
import assert from 'node:assert/strict';
import {captureInvitationCallback} from '../src/invitation-callback.js';
import {invitationDraft,validInvitationEmail,invitationLabels} from '../src/invitations.js';
import {setupPasswordError} from '../src/invitation-setup.js';
const id='22222222-2222-4222-8222-222222222222';
test('invitation callback scrubs provider tokens before explicit session establishment',()=>{
 let clean;
 const result=captureInvitationCallback('https://example.invalid/invite/accept?invitation_id='+id+'#type=invite&access_token=fixture-access&refresh_token=fixture-refresh',v=>clean=v);
 assert.equal(clean,'/invite/accept?invitation_id='+id);
 assert.deepEqual(result,{id,tokens:{access_token:'fixture-access',refresh_token:'fixture-refresh'}});
});
test('invitation callback supports code exchange and existing sessions without trusting URL identity',()=>{
 assert.deepEqual(captureInvitationCallback('https://example.invalid/invite/accept?invitation_id='+id+'&code=fixture-code',()=>{}),{id,code:'fixture-code'});
 assert.deepEqual(captureInvitationCallback('https://example.invalid/invite/accept?invitation_id='+id+'&employee_id=EMP-0001',()=>{}),{id});
});
test('malformed, expired and ambiguous callbacks are rejected and scrubbed',()=>{
 for(const suffix of ['?invitation_id=BAD#access_token=x','?invitation_id='+id+'#type=invite&access_token=x','?invitation_id='+id+'#error=access_denied','?invitation_id='+id+'&invitation_id='+id,'?invitation_id='+id+'#type=recovery&access_token=x&refresh_token=y']){
  let clean;assert.equal(captureInvitationCallback('https://example.invalid/invite/accept'+suffix,v=>clean=v).error,true);
  assert.doesNotMatch(clean,/access_token|refresh_token|error=/);
 }
});
test('pending request reuses its UUID and original email across interrupted response and reload',()=>{
 const values=new Map();const storage={getItem:k=>values.get(k),setItem:(k,v)=>values.set(k,v)};let generated=0;
 const first=invitationDraft(storage,'draft',' Staff@Example.invalid ',()=>{generated++;return id;});
 const restored=invitationDraft(storage,'draft','different@example.invalid',()=>{throw Error('must not regenerate');});
 assert.deepEqual(restored,first);assert.equal(restored.email,'staff@example.invalid');assert.equal(generated,1);
 assert.doesNotMatch(values.get('draft'),/password|access_token|refresh_token/);
});
test('invitation email and password setup validation rejects invalid input',()=>{
 for(const value of ['',null,'bad','a@b','a b@example.invalid','é@example.invalid','a'.repeat(250)+'@b.invalid'])assert.equal(validInvitationEmail(value),false);
 assert.equal(validInvitationEmail('staff@example.invalid'),true);
 assert.match(setupPasswordError('short','short'),/8 characters/);
 assert.match(setupPasswordError('fixture-password','different'),/match/);
 assert.equal(setupPasswordError('fixture-password','fixture-password'),'');
});
test('display statuses map exactly to backend journal states',()=>{
 assert.deepEqual(Object.keys(invitationLabels).sort(),['sending','sent','reconcile','failed','accepted','revoked','expired'].sort());
});
