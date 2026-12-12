import test from 'node:test';
import assert from 'node:assert/strict';
import { availability, fetchCatalog } from '../src/store-catalog.js';

test('availability labels sold out, low and in-stock trays', () => {
  assert.equal(availability(0).kind, 'out');
  assert.equal(availability(1).label, 'Only 1 tray left');
  assert.equal(availability(3).kind, 'low');
  assert.equal(availability(12).label, '12 trays available');
  assert.equal(availability(undefined).kind, 'out');
});
test('fetchCatalog returns rows and turns failures into friendly errors', async () => {
  const rows = [{ size_id: 'S', trays_available: 2 }];
  assert.deepEqual(await fetchCatalog(async () => ({ ok: true, json: async () => ({ catalog: rows }) })), rows);
  await assert.rejects(fetchCatalog(async () => ({ ok: false })), /unavailable/);
  await assert.rejects(fetchCatalog(async () => { throw new TypeError('offline'); }), /Can't reach/);
});
