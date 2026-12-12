import express from 'express';
import { createHash, timingSafeEqual } from 'node:crypto';
import { safeDatabaseError } from './database.js';

const digest = value => createHash('sha256').update(value).digest();
function fail(res, status, code, message) {
  return res.status(status).json({ error: { code, message } });
}
import { bodyError } from './expense-validation.js';

export function expenseRouter(expenses, token) {
  if (!/^[a-f0-9]{32,128}$/i.test(token ?? '')) throw new Error('Set a random hexadecimal EGGTRACK_DEMO_TOKEN of 32 to 128 characters.');
  const expected = digest(token);
  const router = express.Router();
  router.use((req, res, next) => {
    res.set('Cache-Control', 'no-store');
    const auth = /^Bearer ([a-f0-9]{32,128})$/i.exec(req.get('authorization') || '');
    if (!auth || !timingSafeEqual(digest(auth[1]), expected)) {
      res.set('WWW-Authenticate', 'Bearer realm="eggtrack-practice"');
      return fail(res, 401, 'UNAUTHORIZED', 'The practice operator token is required.');
    }
    next();
  });
  router.param('id', (_req, res, next, id) => {
    if (!/^EXP-\d{6}$/.test(id)) return fail(res, 400, 'INVALID_ID', 'Use an expense ID in the format EXP-000000.');
    next();
  });
  function jsonOnly(req, res, next) {
    if (!req.is('application/json')) return fail(res, 415, 'JSON_REQUIRED', 'Send the request body as application/json.');
    next();
  }
  const parse = express.json({ limit: '8kb' });
  function sendExpense(res, row) {
    if (!row) return fail(res, 404, 'EXPENSE_NOT_FOUND', 'This expense was not found in this practice session.');
    return res.json({ expense: row });
  }
  router.post('/', jsonOnly, parse, async (req, res) => {
    const error = bodyError(req.body, true);
    if (error) return fail(res, 400, 'INVALID_EXPENSE', error);
    const row = await expenses.create({ ...req.body, expense_desc: req.body.expense_desc.trim() });
    res.location('/api/expenses/' + row.expense_id).status(201).json({ expense: row });
  });
  router.get('/:id', async (req, res) => sendExpense(res, await expenses.get(req.params.id)));
  router.patch('/:id', jsonOnly, parse, async (req, res) => {
    const error = bodyError(req.body, false);
    if (error) return fail(res, 400, 'INVALID_EXPENSE', error);
    sendExpense(res, await expenses.update(req.params.id, req.body.expense_desc.trim()));
  });
  router.use((error, _req, res, _next) => {
    if (error.type === 'entity.parse.failed') return fail(res, 400, 'INVALID_JSON', 'Check the JSON syntax.');
    if (error.status === 413) return fail(res, 413, 'BODY_TOO_LARGE', 'The JSON body is too large.');
    if (error.status === 415) return fail(res, 415, 'UNSUPPORTED_ENCODING', 'Send UTF-8 JSON.');
    if (error.code === '23503') return fail(res, 400, 'INVALID_REFERENCE', 'Check the expense category and practice employee.');
    if (error.code === '42501') return fail(res, 503, 'DATABASE_ACCESS_DENIED', 'The database role cannot access the practice dataset.');
    res.status(503).json({ error: safeDatabaseError(error) });
  });
  return router;
}
