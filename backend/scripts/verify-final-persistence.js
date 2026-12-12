// Creates ONE explicitly labeled persistent demonstration expense; no deletion.
// Supply an existing Supabase access token in EGGTRACK_ACCESS_TOKEN privately.
// Does not restart or stop any already-running process.
import assert from 'node:assert/strict';
import { loadEnvironment, projectRoot } from '../src/env.js';
import { createFinalApp, finalDatabase, supabaseAuth } from '../src/final-api.js';
const env = loadEnvironment();
const token = env.EGGTRACK_ACCESS_TOKEN;
if (!token) {
  console.error('NOT RUN: EGGTRACK_ACCESS_TOKEN must contain an existing signed-in Supabase access token. Do not place it in .env or command history.');
  process.exit(2);
}
const auth = supabaseAuth(env);
let db, server;
async function start() {
  db = finalDatabase(env, projectRoot);
  server = createFinalApp(db, auth).listen(0, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  return 'http://127.0.0.1:' + server.address().port;
}
async function stop() {
  if (server) await new Promise(resolve => server.close(resolve));
  await db?.close();
  server = db = null;
}
async function request(base, path, method='GET', body) {
  const response = await fetch(base + path, { method, headers: { Authorization: 'Bearer ' + token,
    'Content-Type': 'application/json' }, body: body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(15000), redirect: 'error' });
  return { status: response.status, body: await response.json() };
}
try {
  let base = await start();
  const me = await request(base, '/api/users/me');
  assert.equal(me.status, 200);
  assert.ok(['Farm Manager','Accountant'].includes(me.body.employee.position));
  const created = await request(base, '/api/expenses', 'POST', {expense_date:'2026-12-02',category_id:'CT02',expense_desc:'ITCC 14 persistent API verification',amount:'1.00'});
  assert.equal(created.status,201);
  const id = created.body.expense.expense_id;
  console.log('Created labeled verification expense: ' + id);
  await stop();
  base = await start();
  const read = await request(base, '/api/expenses/' + id);
  assert.equal(read.status,200);
  assert.deepEqual(read.body.expense,created.body.expense);
  const corrected = await request(base, '/api/expenses/' + id,'PATCH',{expense_desc:'ITCC 14 persistent API verification completed'});
  assert.equal(corrected.status,200);
  const invalid = await request(base,'/api/expenses','POST',{expense_date:'2026-12-02',category_id:'CT02',expense_desc:'Rejected verification',amount:'-1.00'});
  assert.equal(invalid.status,400);
  console.log('PASS: create, reconnect with a new app/pool, read, update and invalid amount rejection. Verification row remains in public.expense.');
} catch {
  console.error('FAILED: authenticated persistence verification. No token or raw error was logged. Any successfully created verification row remains.');
  process.exitCode = 1;
} finally { await stop(); }
