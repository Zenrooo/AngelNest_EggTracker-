import test from 'node:test';
import assert from 'node:assert/strict';
import { poolOptions, createDatabase, safeDatabaseError, inTransaction } from '../src/database.js';
import { createApp, EGG_SIZES_SQL } from '../src/app.js';

const env = { DATABASE_URL: 'postgresql://test.user:p%40ss@example.test:5432/postgres?sslmode=require' };

test('pool uses verified TLS, three connections and timeouts without relying on a session-wide access mode', () => {
  const options = poolOptions(env, '.');
  assert.equal(options.ssl.rejectUnauthorized, true);
  assert.equal(options.max, 3);
  assert.equal(options.password, 'p@ss');
  assert.equal(options.port, 5432);
  assert.equal(options.options, undefined);
  assert.ok(options.connectionTimeoutMillis > 0 && options.statement_timeout > 0);
  assert.equal(options.connectionString, undefined);
});

test('configuration rejects unsafe TLS/options, invalid URI and unreadable CA without leaking secrets', () => {
  for (const input of [
    { DATABASE_URL: 'secret-malformed-uri' },
    { DATABASE_URL: env.DATABASE_URL.replace('5432', '6543') },
    { DATABASE_URL: env.DATABASE_URL.replace('require', 'disable') },
    { DATABASE_URL: env.DATABASE_URL + '&options=-c%20row_security=off' },
    { ...env, NODE_TLS_REJECT_UNAUTHORIZED: '0' },
    { ...env, DATABASE_CA_CERT: 'missing-ca.crt' },
  ]) assert.throws(() => poolOptions(input, '.'), error => !error.message.includes('secret-malformed-uri') && !error.message.includes('p%40ss'));
  assert.equal(poolOptions({}, '.'), null);
});

test('missing configuration does not connect and errors are safely classified', async () => {
  const db = createDatabase({}, '.', class { constructor() { assert.fail('must not connect'); } });
  assert.equal(db.configured, false);
  await assert.rejects(db.query('SELECT 1'), { code: 'DATABASE_NOT_CONFIGURED' });
  await db.close();
  for (const [code, expected] of [['42P01', 'SCHEMA_NOT_READY'], ['42501', 'DATABASE_ACCESS_DENIED'], ['28P01', 'DATABASE_AUTH_FAILED'], ['SELF_SIGNED_CERT_IN_CHAIN', 'DATABASE_TLS_ERROR'], ['unknown', 'DATABASE_UNAVAILABLE']]) {
    const result = safeDatabaseError({ code, message: 'password=secret-token-123 host=private-host-456' });
    assert.equal(result.code, expected);
    assert.doesNotMatch(JSON.stringify(result), /secret-token-123|private-host-456/);
  }
});

test('pool forwards queries and releases resources on shutdown', async () => {
  const calls = [];
  class FakePool {
    on(name, callback) { assert.equal(name, 'error'); assert.equal(typeof callback, 'function'); }
    async connect() {
      return {
        async query(text, values) { calls.push([text, values]); return { rows: [] }; },
        release(discard) { calls.push({ discard }); },
      };
    }
    async end() { calls.push('closed'); }
  }
  const db = createDatabase(env, '.', FakePool);
  await db.query('SELECT $1::int', [1]);
  await db.close();
  assert.deepEqual(calls, [['BEGIN READ ONLY', undefined], ['SELECT $1::int', [1]], ['COMMIT', undefined], {discard:false}, 'closed']);
});

test('transaction failures roll back and discard a connection if cleanup fails', async () => {
  for (const rollbackFails of [false, true]) {
    const commands = [];
    const client = {
      async query(sql) {
        commands.push(sql);
        if (sql === 'ROLLBACK' && rollbackFails) throw new Error('Connection lost');
      },
      release(discard) { assert.equal(discard, rollbackFails); commands.push('release'); },
    };
    const failure = new Error('operation failed');
    await assert.rejects(inTransaction({connect:async () => client}, false, () => { throw failure; }), error => error === failure);
    assert.deepEqual(commands, ['BEGIN READ WRITE', 'ROLLBACK', 'release']);
  }
});

async function withServer(database, fn) {
  const server = createApp(database).listen(0, '127.0.0.1');
  await new Promise(resolve => server.once('listening', resolve));
  try { await fn(`http://127.0.0.1:${server.address().port}`); }
  finally { await new Promise(resolve => server.close(resolve)); }
}

test('health is preserved; egg sizes come from the SQL result including decimal strings', async () => {
  let reads = 0;
  const rows = [{ size_id: 'SZ03', size_name: 'Large', unit_price: '8.00' }];
  await withServer({ async query(sql) { reads++; assert.equal(sql, EGG_SIZES_SQL); return { rows }; } }, async base => {
    assert.deepEqual(await (await fetch(base + '/api/health')).json(), { status: 'ok', application: 'EggTrack' });
    assert.equal(reads, 0);
    const response = await fetch(base + '/api/egg-sizes');
    assert.equal(response.status, 200);
    assert.equal(response.headers.get('cache-control'), 'no-store');
    assert.deepEqual(await response.json(), { eggSizes: rows });
    assert.equal(reads, 1);
  });
});

test('empty tables return no invented rows; missing/denied/unavailable databases return safe errors', async () => {
  await withServer({ query: async () => ({ rows: [] }) }, async base => {
    assert.deepEqual(await (await fetch(base + '/api/egg-sizes')).json(), { eggSizes: [] });
  });
  for (const code of ['DATABASE_NOT_CONFIGURED', '42P01', '42501', '28P01', 'ECONNREFUSED']) {
    await withServer({ query: async () => { throw Object.assign(new Error('credentials secret'), { code }); } }, async base => {
      const response = await fetch(base + '/api/egg-sizes');
      assert.equal(response.status, 503);
      assert.doesNotMatch(JSON.stringify(await response.json()), /credentials secret/);
      assert.equal((await fetch(base + '/api/health')).status, 200);
    });
  }
});
