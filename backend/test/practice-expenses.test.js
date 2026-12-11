import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { once } from 'node:events';
import { createApp } from '../src/app.js';
import { expenseRouter } from '../src/expense-routes.js';

async function withPractice(store, run) {
  const token = randomBytes(32).toString('hex');
  const app = createApp({});
  app.use('/api/expenses', expenseRouter(store, token));
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  const url = 'http://127.0.0.1:' + server.address().port + '/api/expenses';
  const headers = { authorization: 'Bearer ' + token, 'content-type': 'application/json' };
  try { await run(url, headers); }
  finally { await new Promise(resolve => server.close(resolve)); }
}
const body = { expense_date: '2026-12-01', category_id: 'CT02', expense_desc: 'Receipt books', amount: '125.50' };

test('ordinary API keeps expense routes closed; practice routes require a strong configured token', async () => {
  assert.throws(() => expenseRouter({}, ''));
  const server = createApp({}).listen(0, '127.0.0.1');
  await once(server, 'listening');
  try { assert.equal((await fetch('http://127.0.0.1:' + server.address().port + '/api/expenses', {method:'POST'})).status, 404); }
  finally { await new Promise(resolve => server.close(resolve)); }
});

test('unauthorized reads and writes are rejected before processing the body', async () => {
  await withPractice({}, async (url, headers) => {
    for (const method of ['POST', 'GET', 'PATCH']) {
      const path = method === 'POST' ? url : url + '/EXP-000001';
      const res = await fetch(path, { method, headers: { ...headers, authorization: 'Bearer ' + '0'.repeat(32) } });
      assert.equal(res.status, 401);
      assert.equal((await res.json()).error.code, 'UNAUTHORIZED');
    }
  });
});

test('expense validation rejects invalid amounts, dates, invalid IDs and operator overrides before any write', async () => {
  await withPractice({}, async (url, headers) => {
    for (const values of [{ amount: -1 }, { amount: 0 }, { amount: '12345678' }, { amount: '1.234' },
      { expense_date: '2026-02-30' }, { expense_desc:'  ' }, {category_id:'ZZ02'}, { employee_id:'EMP-0002' }]) {
      const res = await fetch(url, {method:'POST', headers, body:JSON.stringify({...body, ...values})});
      assert.equal(res.status, 400);
      assert.equal((await res.json()).error.code, 'INVALID_EXPENSE');
    }
    assert.equal((await fetch(url + '/bad-id', { headers })).status, 400);
    assert.equal((await fetch(url + '/EXP-000001', { method:'PATCH',headers,body:'{"amount":"1.50"}' })).status, 400);
    assert.equal((await fetch(url, {method:'POST',headers,body:'{' })).status, 400);
    assert.equal((await fetch(url, {method:'POST',headers:{...headers,'content-type':'text/plain'},body:'valid'})).status,415);
    assert.equal((await fetch(url, {method:'POST',headers,body:JSON.stringify({text:'a'.repeat(9000)})})).status,413);
  });
});

test('missing rows, foreign key failures and database errors produce safe JSON', async () => {
  const store = {
    get: async () => undefined,
    create: async () => { throw Object.assign(new Error('sensitive detail'), {code:'23503'}); },
    update: async () => { throw new Error('sensitive detail'); },
  };
  await withPractice(store, async (url, headers) => {
    assert.equal((await fetch(url + '/EXP-000001', {headers})).status,404);
    const post = await fetch(url, {method:'POST',headers,body:JSON.stringify(body)});
    assert.equal(post.status,400);
    assert.equal((await post.json()).error.code,'INVALID_REFERENCE');
    const patch = await fetch(url + '/EXP-000001', {method:'PATCH',headers,body:'{"expense_desc":"Receipt paper"}'});
    assert.equal(patch.status,503);
    assert.doesNotMatch(await patch.text(), /sensitive detail/);
  });
});
