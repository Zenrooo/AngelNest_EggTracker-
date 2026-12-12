import test from 'node:test';
import assert from 'node:assert/strict';
import {callbackOrigin,signupCallbackUrl,invitationCallbackUrl} from '../src/callback-config.js';
import {captureRegistrationCallback} from '../src/registration-callback.js';
import {captureInvitationCallback} from '../src/invitation-callback.js';
const local='http://127.0.0.1:5173',stage='https://eggtrack-staging.example.test',id='22222222-2222-4222-8222-222222222222';
test('local and staging callback destinations use the actual trusted frontend origin',()=>{
 for(const origin of [local,stage]){
  const staging=origin===stage;
  assert.equal(signupCallbackUrl(origin,stage,staging),origin+'/register/confirm');
  assert.equal(invitationCallbackUrl(origin,stage,staging),origin+'/invite/accept');
 }
 for(const configured of ['', 'http://example.test','https://localhost','https://example.test/path','https://user:pass@example.test','https://example.test?redirect=evil'])assert.throws(()=>callbackOrigin(stage,configured,true));
 assert.throws(()=>callbackOrigin('https://other.example.test',stage,true));
 assert.throws(()=>callbackOrigin('http://example.test',null,false));
});
test('signup and invitation fragments are accepted on local and staging and scrubbed before use',()=>{
 for(const origin of [local,stage]){
  let clean;
  const signup=captureRegistrationCallback(origin+'/register/confirm#type=signup&access_token=fixture&refresh_token=fixture-refresh',value=>clean=value);
  assert.equal(clean,'/register/confirm');assert.equal(signup.tokens.access_token,'fixture');
  const invite=captureInvitationCallback(origin+'/invite/accept?invitation_id='+id+'#type=invite&access_token=fixture&refresh_token=fixture-refresh',value=>clean=value);
  assert.equal(clean,'/invite/accept?invitation_id='+id);assert.equal(invite.tokens.access_token,'fixture');
 }
});
