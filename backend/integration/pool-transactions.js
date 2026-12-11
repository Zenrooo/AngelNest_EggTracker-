// Opt-in live verification. Every statement below reads a setting or selects zero rows.
import test from 'node:test';
import assert from 'node:assert/strict';
import { loadEnvironment, projectRoot } from '../src/env.js';
import { finalDatabase } from '../src/final-api.js';

test('the configured PostgreSQL pool enforces read mode and isolates explicit write transactions', async () => {
  const db = finalDatabase(loadEnvironment(), projectRoot);
  const setting = 'SHOW transaction_read_only';
  const emptyLock = 'SELECT size_id FROM public.egg_size WHERE false FOR UPDATE';
  try {
    assert.equal((await db.query(setting)).rows[0].transaction_read_only, 'on');
    await assert.rejects(db.query(emptyLock), {code:'25006'});
    await db.write(async client => {
      assert.equal((await client.query(setting)).rows[0].transaction_read_only, 'off');
      assert.equal((await client.query(emptyLock)).rowCount, 0);
      assert.equal((await db.query(setting)).rows[0].transaction_read_only, 'on');
    });
    for (let index = 0; index < 3; index++) {
      assert.equal((await db.query(setting)).rows[0].transaction_read_only, 'on');
    }
  } finally {
    await db.close();
  }
});
