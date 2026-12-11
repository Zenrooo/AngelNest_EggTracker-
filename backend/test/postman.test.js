import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';

const docs = new URL('../../docs/', import.meta.url);
const load = name => JSON.parse(readFileSync(new URL(name, docs), 'utf8'));
const helper = load('EggTrack_Postman_SignIn.postman_collection.json').item[0];
const final = load('EggTrack_Final_API.postman_collection.json');
// The Postman sandbox already binds the legacy iteration variable named data.
const compile = event => new Function('pm', 'data', event.script.exec.join('\n'));

test('all exported Postman collections and their scripts parse', () => {
  function visit(item) {
    for (const event of item.event ?? []) compile(event);
    for (const child of item.item ?? []) visit(child);
  }
  for (const file of readdirSync(docs).filter(name => name.endsWith('.postman_collection.json'))) visit(load(file));
});

test('the sign-in helper stores only a successful token and the final requests use that environment variable', () => {
  const template = load('EggTrack_Final_Local.postman_environment.json');
  assert.equal(template.values.find(v => v.key === 'accessToken').value, '');
  function checkBearer(item) {
    if (item.request) assert.equal(item.request.auth.bearer.find(v => v.key === 'token').value, '{{accessToken}}');
    for (const child of item.item ?? []) checkBearer(child);
  }
  checkBearer(final);
  for (const status of [200, 401]) {
    const values = new Map(Object.entries({supabaseUrl:'https://project.example', supabasePublishableKey:'fixture',
      signInEmail:' qa@example.invalid ', signInPassword:'fixture"password', accessToken:'old'}));
    const scope = map => ({get:k=>map.get(k), set:(k,v)=>map.set(k,v), unset:k=>map.delete(k)});
    const pm = {
      environment:scope(values), variables:scope(new Map()),
      execution:{skipRequest:()=>assert.fail('unexpected skip')},
      response:{code:status, json:()=>status===200 ? {access_token:'test.fake.signature'} : {}},
      test:(_name, fn)=>fn(), expect:actual=>({to:{eql:()=>assert.equal(actual,status===200)}}),
      visualizer:{set(){}},
    };
    compile(helper.event[0])(pm);
    assert.equal(values.get('accessToken'), '');
    assert.deepEqual(JSON.parse(pm.variables.get('signInBody')), {email:'qa@example.invalid',password:'fixture"password'});
    compile(helper.event[1])(pm);
    assert.equal(values.get('accessToken'), status===200 ? 'test.fake.signature' : '');
    assert.equal(values.get('signInPassword'), '');
    assert.equal(pm.variables.get('signInBody'), undefined);
  }
});
