// Isolated HTTP authorization tests. These fixtures do not verify live Supabase persistence.

import test from 'node:test';
import assert from 'node:assert/strict';
import { createFinalApp } from '../src/final-api.js';
async function run(employee, action, authError = false) {
  let writes = 0;
  const db = { query: async () => ({ rows: employee ? [employee] : [] }), write: async () => { writes++; throw new Error('unexpected write'); } };
  const auth = { getUser: async () => authError ? {error: true} : {data: {user: {id:'fixture-user'}}} };
  const server = createFinalApp(db, auth).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try { await action('http://127.0.0.1:' + server.address().port, () => writes); }
  finally { await new Promise(resolve => server.close(resolve)); }
}
const active = { employee_id:'EMP-0001', fname:'Test', lname:'Fixture', position:'Farm Manager', status:'Active' };
const headers = { authorization: 'Bearer unit-test-token-not-a-real-credential', 'content-type':'application/json' };
test('final API rejects missing and invalid credentials', async () => {
  await run(active, async url => {
    assert.equal((await fetch(url+'/api/expenses')).status,401);
  });
  await run(active, async url => assert.equal((await fetch(url+'/api/users/me',{headers})).status,401),true);
});
test('unlinked, inactive and unrecognized employees are denied', async () => {
  for (const employee of [null,{...active,status:'Inactive'},{...active,position:'Administrator'}])
    await run(employee, async url => assert.equal((await fetch(url+'/api/users/me',{headers})).status,403));
});
test('worker cannot read expenses, sales or users, or write an expense', async () => {
  await run({...active,position:'Farm Worker'},async (url,writes) => {
    for (const path of ['/api/expenses','/api/sales','/api/employees']) assert.equal((await fetch(url+path,{headers})).status,403);
    assert.equal((await fetch(url+'/api/expenses',{method:'POST',headers,body:'{}'})).status,403);
    assert.equal(writes(),0);
  });
});
test('manager identity and validation do not trust caller supplied employee IDs', async () => {
  await run(active,async (url,writes) => {
    assert.deepEqual((await (await fetch(url+'/api/users/me',{headers})).json()).employee,active);
    for (const body of [{employee_id:'EMP-9999'}, {expense_desc:'Test',category_id:'CT02',expense_date:'2026-12-02',amount:'-1.00'}])
      assert.equal((await fetch(url+'/api/expenses',{method:'POST',headers,body:JSON.stringify(body)})).status,400);
    assert.equal((await fetch(url+'/api/expenses',{method:'POST',headers,body:'{'})).status,400);
    assert.equal(writes(),0);
    assert.equal((await fetch(url+'/api/orders',{headers})).status,200);
  });
});

test('expense filters validate input and bind query values behind existing role checks', async t => {
  const calls = [];
  let employee = active;
  const db = {
    async query(sql, values) {
      if (sql.includes('employee_auth_link')) return { rows: [employee] };
      calls.push({sql, values});
      return {rows: []};
    },
    write() { assert.fail('A filter must never write'); },
  };
  const server = createFinalApp(db, {getUser:async () => ({data:{user:{id:'fixture-user'}}})}).listen(0,'127.0.0.1');
  await new Promise(resolve => server.once('listening',resolve));
  const base = 'http://127.0.0.1:' + server.address().port + '/api/expenses';
  try {
    const cases = [
      ['unfiltered', '', [], ''],
      ['start', '?from=2026-12-01', ['2026-12-01'], ' WHERE expense_date >= $1'],
      ['end', '?to=2026-12-05', ['2026-12-05'], ' WHERE expense_date <= $1'],
      ['range', '?from=2026-12-01&to=2026-12-05', ['2026-12-01','2026-12-05'], ' WHERE expense_date >= $1 AND expense_date <= $2'],
      ['category', '?category_id=CT02', ['CT02'], ' WHERE category_id = $1'],
      ['combined', '?from=2026-12-01&to=2026-12-05&category_id=CT02', ['2026-12-01','2026-12-05','CT02'], ' WHERE expense_date >= $1 AND expense_date <= $2 AND category_id = $3'],
      ['leap day', '?from=2024-02-29&to=2024-02-29', ['2024-02-29','2024-02-29'], ' WHERE expense_date >= $1 AND expense_date <= $2'],
    ];
    for (const [name, query, values, where] of cases) await t.test(name,async()=>{
      const response = await fetch(base+query,{headers});
      assert.equal(response.status,200);
      assert.deepEqual(await response.json(),{expenses:[]});
      const call=calls.at(-1);
      assert.deepEqual(call.values,values);
      assert.equal(call.sql,'SELECT expense_id,expense_date::text,category_id,expense_desc,amount::text,employee_id FROM public.expense'+where+' ORDER BY expense_date DESC,expense_id LIMIT 500');
    });
    for (const query of ['from=2026-02-29','to=2026-04-31','from=2026-2-01','from=1899-12-31','from=','category_id=','category_id=CT2','category_id=CT02%27%20OR%201=1','from=2026-12-06&to=2026-12-05','from=2026-12-01&from=2026-12-02','category_id=CT01&category_id=CT02']) {
      const before=calls.length;
      const response=await fetch(base+'?'+query,{headers});
      assert.equal(response.status,400,query);
      assert.equal((await response.json()).error.code,'INVALID_FILTER');
      assert.equal(calls.length,before);
    }
    const before=calls.length;
    assert.equal((await fetch(base+'?from=2026-12-01')).status,401);
    for (const position of ['Farm Worker','Sales Staff','Inventory Staff']) {
      employee={...active,position};
      assert.equal((await fetch(base+'?from=2026-12-01',{headers})).status,403);
    }
    assert.equal(calls.length,before);
    employee={...active,position:'Accountant'};
    assert.equal((await fetch(base+'?category_id=CT02',{headers})).status,200);
  } finally { await new Promise(resolve=>server.close(resolve)); }
});
