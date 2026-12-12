import test from 'node:test';
import assert from 'node:assert/strict';
import { createFinalApp } from '../src/final-api.js';

const token = 'isolated-test-identity-only';
async function start(app) {
  const server = app.listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  return { base: 'http://127.0.0.1:' + server.address().port + '/api', close: () => new Promise(resolve => server.close(resolve)) };
}
const json = (body, extra = {}) => ({ method: 'POST', headers: { authorization: 'Bearer ' + token, 'content-type': 'application/json', ...extra }, body: JSON.stringify(body) });

test('a customer sees only the record and sales linked to their own login', async () => {
  const queries = [];
  const db = { query: async (sql, values) => {
    queries.push({ sql, values });
    if (sql.includes('customer_auth_link')) return { rows: values[0] === 'linked-user' ? [{ customer_id: 'CUS-0003', customer_name: 'Pedro Reyes', contact_no: null }] : [] };
    if (sql.includes('FROM public.sale s')) return { rows: [{ sale_no: 'SAL-0003', lines: [] }] };
    return { rows: [] };
  } };
  let user = 'linked-user';
  const { base, close } = await start(createFinalApp(db, { getUser: async () => ({ data: { user: { id: user } } }) }));
  const headers = { authorization: 'Bearer ' + token };
  try {
    assert.equal((await fetch(base + '/customer/me')).status, 401);
    const me = await fetch(base + '/customer/me', { headers });
    assert.equal(me.status, 200);
    assert.equal((await me.json()).customer.customer_id, 'CUS-0003');
    const sales = await fetch(base + '/customer/sales', { headers });
    assert.equal(sales.status, 200);
    const salesQuery = queries.find(q => q.sql.includes('FROM public.sale s'));
    assert.deepEqual(salesQuery.values, ['CUS-0003']);
    assert.ok(!salesQuery.sql.includes('employee_id'), 'staff identity must not be exposed to customers');
    user = 'unlinked-user';
    assert.equal((await fetch(base + '/customer/me', { headers })).status, 403);
    // A customer token never works on staff endpoints.
    assert.equal((await fetch(base + '/sales', { headers })).status, 403);
  } finally { await close(); }
});

test('staff create customer logins safely and roll back an orphaned login', async () => {
  let role = 'Sales Staff', linked = false, failWrite = false;
  const calls = { created: [], deleted: [], inserts: [] };
  const db = {
    query: async (sql) => {
      if (sql.includes('employee_auth_link')) return { rows: [{ employee_id: 'EMP-0006', position: role, status: 'Active' }] };
      if (sql.includes('FROM public.customer_auth_link')) return { rows: linked ? [{ login_email: 'a@b.ph' }] : [], rowCount: linked ? 1 : 0 };
      if (sql.includes('FROM public.customer WHERE')) return { rows: [{}], rowCount: 1 };
      return { rows: [] };
    },
    write: async work => work({ query: async (sql, values) => { if (failWrite) throw new Error('db down'); calls.inserts.push(values); } }),
  };
  const admin = {
    createUser: async args => { calls.created.push(args); return { data: { user: { id: '123e4567-e89b-12d3-a456-426614174000' } } }; },
    deleteUser: async id => { calls.deleted.push(id); },
  };
  const auth = { getUser: async () => ({ data: { user: { id: 'staff' } } }) };
  const url = '/customers/CUS-0003/account';
  const good = { email: ' Pedro@Example.PH ', password: 'temporary-pass-1' };
  const noAdmin = await start(createFinalApp(db, auth));
  const { base, close } = await start(createFinalApp(db, auth, admin));
  try {
    assert.equal((await fetch(noAdmin.base + url, json(good))).status, 503);
    role = 'Accountant';
    assert.equal((await fetch(base + url, json(good))).status, 403);
    role = 'Sales Staff';
    for (const body of [{}, { email: 'nope', password: good.password }, { email: 'a@b.ph', password: 'short' }, { ...good, role: 'admin' }])
      assert.equal((await fetch(base + url, json(body))).status, 400);
    assert.equal(calls.created.length, 0);
    const ok = await fetch(base + url, json(good));
    assert.equal(ok.status, 201);
    assert.deepEqual(await ok.json(), { account: { login_email: 'pedro@example.ph' } });
    assert.equal(calls.created[0].email_confirm, true);
    assert.deepEqual(calls.inserts[0].slice(1), ['CUS-0003', 'pedro@example.ph', 'EMP-0006']);
    failWrite = true;
    assert.equal((await fetch(base + url, json(good))).status, 503);
    assert.deepEqual(calls.deleted, ['123e4567-e89b-12d3-a456-426614174000']);
    failWrite = false; linked = true;
    assert.equal((await fetch(base + url, json(good))).status, 409);
  } finally { await close(); await noAdmin.close(); }
});
