import { farmRouter } from './farm-routes.js';
import { employeeRouter, employeePositions } from './employee-routes.js';
import express from 'express';
import {verifySupabaseSession} from './session.js';
import {invitationRouter} from './invitation-routes.js';
import {registrationRouter} from './registration-routes.js';
import {corsMiddleware} from './host-routing.js';
import {nosqlRouter} from './nosql.js';
import {customerRouter} from './customer-routes.js';
import {staffOrderRouter} from './order-routes.js';
import pg from 'pg';
import { createClient } from '@supabase/supabase-js';
import { randomInt } from 'node:crypto';
import { inTransaction, poolOptions, readQuery } from './database.js';
import { bodyError, validDate } from './expense-validation.js';

export const roles = {
  expenses: ['Farm Manager', 'Accountant'],
  users: ['Farm Manager'],
  sales: ['Farm Manager', 'Accountant', 'Sales Staff'],
};
const allowedRoles = employeePositions;
const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });
export function finalDatabase(env, root) {
  const options = poolOptions(env, root);
  if (!options) throw new Error('Database configuration is missing.');
  const pool = new pg.Pool(options);
  pool.on('error', () => console.error('Database connection interrupted.'));
  return {
    query: (text, values) => readQuery(pool, text, values),
    write: work => inTransaction(pool, false, work),
    close: () => pool.end(),
  };
}
// Browser routes handled by the staff single-page app (index.html).
export const spaRoutes = ['/register', '/register/confirm', '/register/status', '/invite/accept', '/customer-portal'];
export function createFinalApp(db, auth, {invitations = {},registrations = {},corsOrigins=[],nosql=null,frontendDir=null,trustProxy=false} = {}) {
  const app = express();
  app.disable('x-powered-by');
  // Only when explicitly configured: the number of reverse-proxy hops in front of this server.
  if (trustProxy !== false) app.set('trust proxy', trustProxy);
  if (frontendDir) {
    // Optional single-origin hosting: serve the built Vite pages next to the API.
    const headers = { 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' };
    const assets = express.static(frontendDir, { index: 'index.html', setHeaders: (res, file) => {
      res.set(headers);
      res.set('Cache-Control', /[\\/]assets[\\/]/.test(file) ? 'public, max-age=31536000, immutable' : 'no-cache');
    } });
    app.use((req, res, next) => req.path === '/api' || req.path.startsWith('/api/') ? next() : assets(req, res, next));
    app.get(spaRoutes, (_req, res) => { res.set(headers).set('Cache-Control', 'no-cache'); res.sendFile('index.html', { root: frontendDir }); });
  }
  if(corsOrigins.length)app.use('/api',corsMiddleware(corsOrigins));
  // Loopback deployment, same-origin Vite proxy; no permissive CORS or proxy trust.
  const requests = new Map();
  app.use((req, res, next) => {
    res.set({ 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff', 'Referrer-Policy': 'no-referrer', 'X-Frame-Options': 'DENY' });
    const now = Date.now();
    for (const [key, value] of requests) if (value.until <= now) requests.delete(key);
    const key = req.ip;
    const entry = requests.get(key) || { count: 0, until: now + 60000 };
    requests.set(key, entry);
    if (++entry.count > 120) { res.set('Retry-After', '60'); return fail(res, 429, 'RATE_LIMITED', 'Wait one minute and retry.'); }
    next();
  });
  app.get('/api/health', (_req, res) => res.json({ status: 'ok', application: 'EggTrack', mode: 'persistent' }));
  // Public, read-only egg catalog (no login). Only sizes, prices and WHOLE trays available are
  // returned: no raw egg counts, inventory history, staff, customer or financial data.
  const catalogHits = new Map();
  app.get('/api/public/catalog', async (req, res) => {
    const now = Date.now();
    for (const [key, value] of catalogHits) if (value.until <= now) catalogHits.delete(key);
    const entry = catalogHits.get(req.ip) || { count: 0, until: now + 60000 };
    catalogHits.set(req.ip, entry);
    if (++entry.count > 30) { res.set('Retry-After', '60'); return fail(res, 429, 'RATE_LIMITED', 'Too many requests. Wait a minute and refresh.'); }
    const { rows } = await db.query(`SELECT s.size_id, s.size_name, s.unit_price::text AS unit_price,
        (s.unit_price * 30)::numeric(10,2)::text AS tray_price,
        (COALESCE(i.available_stock, 0) / 30)::int AS trays_available
      FROM public.egg_size s LEFT JOIN LATERAL (SELECT available_stock FROM public.inventory
        WHERE size_id = s.size_id ORDER BY inventory_date DESC LIMIT 1) i ON true
      ORDER BY s.size_id`);
    res.json({ catalog: rows, eggs_per_tray: 30 });
  });
  app.use('/api', invitationRouter(db,auth,invitations));
  app.use('/api', registrationRouter(db,auth,registrations));
  app.use('/api/customer', customerRouter(db,auth));
  app.use('/api', verifySupabaseSession(auth), async (req, res, next) => {
    const { rows } = await db.query(`SELECT e.employee_id, e.fname, e.lname, e.position, e.status
      FROM public.employee_auth_link l JOIN public.employee e ON e.employee_id=l.employee_id
      WHERE l.auth_user_id=$1`, [req.authUser.id]);
    if (rows.length === 1 && rows[0].status !== 'Active')
      return fail(res, 403, 'EMPLOYEE_INACTIVE', 'Your employee account is inactive. Contact the Farm Manager.');
    if (rows.length !== 1 || !allowedRoles.includes(rows[0].position))
      return fail(res, 403, 'EMPLOYEE_ACCESS_DENIED', 'An active linked employee account is required.');
    req.employee = rows[0];
    next();
  });
  const permit = resource => (req, res, next) => roles[resource].includes(req.employee.position)
    ? next() : fail(res, 403, 'FORBIDDEN', 'Your employee role cannot perform this operation.');
  app.get('/api/users/me', (req, res) => res.json({ employee: req.employee }));
  app.use('/api/staff/orders', staffOrderRouter(db));
  if(nosql)app.use('/api/nosql',nosqlRouter(nosql));
  app.use(['/api/users', '/api/employees'], permit('users'), employeeRouter(db));
  app.get('/api/egg-sizes', async (_req, res) => res.json({ eggSizes: (await db.query('SELECT size_id,size_name,unit_price FROM public.egg_size ORDER BY size_id')).rows }));
  app.get('/api/production', async (_req, res) => res.json({ production: (await db.query('SELECT p.production_id,p.production_date::text,p.employee_id,d.size_id,d.quantity FROM public.production p JOIN public.production_detail d USING(production_id) ORDER BY p.production_date DESC,p.production_id LIMIT 1000')).rows }));
  // Latest inventory record per egg size (one row per size). Starting, produced and sold are that
  // record's own figures, not all-time totals; available_stock = starting + produced - sold (ck_inventory_formula).
  app.get('/api/inventory', async (_req, res) => res.json({ inventory: (await db.query('SELECT DISTINCT ON(i.size_id) i.size_id,s.size_name,i.inventory_date::text,i.starting_stock,i.quantity_produced,i.quantity_sold,i.available_stock FROM public.inventory i JOIN public.egg_size s ON s.size_id=i.size_id ORDER BY i.size_id,i.inventory_date DESC')).rows }));
  app.get('/api/sales', permit('sales'), async (_req, res) => res.json({ sales: (await db.query('SELECT sale_no,sale_date::text,sale_type,customer_id,employee_id,total_amount FROM public.sale ORDER BY sale_date DESC,sale_no LIMIT 500')).rows }));
  app.get('/api/expense-categories', permit('expenses'), async (_req, res) => res.json({ categories: (await db.query('SELECT category_id,category_name FROM public.expense_category ORDER BY category_id')).rows }));
  app.use('/api/expenses', permit('expenses'));
  const fields = 'expense_id,expense_date::text,category_id,expense_desc,amount::text,employee_id';
  app.get('/api/expenses', async (req, res) => {
    const { from, to, category_id } = req.query;
    if ((from !== undefined && !validDate(from)) || (to !== undefined && !validDate(to)))
      return fail(res, 400, 'INVALID_FILTER', 'Use real dates as YYYY-MM-DD, from 1900 onward.');
    if (from !== undefined && to !== undefined && from > to)
      return fail(res, 400, 'INVALID_FILTER', 'The start date must be on or before the end date.');
    if (category_id !== undefined && (typeof category_id !== 'string' || !/^CT\d{2}$/.test(category_id)))
      return fail(res, 400, 'INVALID_FILTER', 'Use a category ID such as CT02.');
    const conditions = [];
    const values = [];
    for (const [value, column, operator] of [
      [from, 'expense_date', '>='], [to, 'expense_date', '<='], [category_id, 'category_id', '='],
    ]) {
      if (value !== undefined) {
        values.push(value);
        conditions.push(`${column} ${operator} $${values.length}`);
      }
    }
    const where = conditions.length ? ' WHERE ' + conditions.join(' AND ') : '';
    const result = await db.query(`SELECT ${fields} FROM public.expense${where} ORDER BY expense_date DESC,expense_id LIMIT 500`, values);
    res.json({ expenses: result.rows });
  });
  app.param('expenseId', (req, res, next, id) => /^EXP-\d{6}$/.test(id) ? next() : fail(res, 400, 'INVALID_ID', 'Use an expense ID such as EXP-000001.'));
  const respond = (res, row) => row ? res.json({ expense: row }) : fail(res, 404, 'EXPENSE_NOT_FOUND', 'Expense not found.');
  app.get('/api/expenses/:expenseId', async (req, res) => respond(res, (await db.query(`SELECT ${fields} FROM public.expense WHERE expense_id=$1`, [req.params.expenseId])).rows[0]));
  const jsonOnly = (req, res, next) => req.is('application/json') ? next() : fail(res, 415, 'JSON_REQUIRED', 'Send application/json.');
  app.post('/api/expenses', jsonOnly, express.json({ limit: '8kb' }), async (req, res) => {
    const error = bodyError(req.body, true);
    if (error) return fail(res, 400, 'INVALID_EXPENSE', error);
    const row = await db.write(async client => {
      for (let i = 0; i < 5; i++) {
        const id = 'EXP-' + String(randomInt(1000000)).padStart(6, '0');
        const { rows } = await client.query(`INSERT INTO public.expense(expense_id,expense_date,category_id,expense_desc,amount,employee_id)
          VALUES($1,$2,$3,$4,$5,$6) ON CONFLICT(expense_id) DO NOTHING RETURNING ${fields}`,
        [id, req.body.expense_date, req.body.category_id, req.body.expense_desc.trim(), req.body.amount, req.employee.employee_id]);
        if (rows.length) return rows[0];
      }
      throw new Error('ID allocation failed');
    });
    res.location('/api/expenses/' + row.expense_id).status(201).json({ expense: row });
  });
  app.patch('/api/expenses/:expenseId', jsonOnly, express.json({ limit: '8kb' }), async (req, res) => {
    const error = bodyError(req.body, false);
    if (error) return fail(res, 400, 'INVALID_EXPENSE', error);
    const row = await db.write(async client => (await client.query(`UPDATE public.expense SET expense_desc=$2 WHERE expense_id=$1 RETURNING ${fields}`, [req.params.expenseId, req.body.expense_desc.trim()])).rows[0]);
    respond(res, row);
  });
  app.put('/api/expenses/:expenseId', jsonOnly, express.json({ limit: '8kb' }), async (req, res) => {
    const error = bodyError(req.body, true);
    if (error) return fail(res, 400, 'INVALID_EXPENSE', error);
    const row = await db.write(async client => (await client.query(`UPDATE public.expense SET expense_date=$2,category_id=$3,expense_desc=$4,amount=$5 WHERE expense_id=$1 RETURNING ${fields}`,
      [req.params.expenseId,req.body.expense_date,req.body.category_id,req.body.expense_desc.trim(),req.body.amount])).rows[0]);
    respond(res,row);
  });
  app.delete('/api/expenses/:expenseId', permit('users'), async (req,res) => {
    const removed=await db.write(async client=>(await client.query('DELETE FROM public.expense WHERE expense_id=$1 RETURNING expense_id',[req.params.expenseId])).rows[0]);
    if(!removed)return fail(res,404,'EXPENSE_NOT_FOUND','Expense not found.');
    res.status(204).end();
  });
  app.use('/api', farmRouter(db));
  app.use('/api', (_req, res) => fail(res, 404, 'NOT_FOUND', 'API route not found.'));
  app.use((error, _req, res, _next) => {
    if (error.type === 'entity.parse.failed') return fail(res, 400, 'INVALID_JSON', 'Check JSON syntax.');
    if (error.status === 413) return fail(res, 413, 'BODY_TOO_LARGE', 'Request is too large.');
    if (error.status === 415) return fail(res, 415, 'UNSUPPORTED_ENCODING', 'Send UTF-8 application/json.');
    if (['23505','40001','40P01'].includes(error.code)) return fail(res,409,'WRITE_CONFLICT','The transaction conflicted with another write. Refresh records before retrying.');
    if (['23503', '23514', '22001', '22P02'].includes(error.code)) return fail(res, 400, 'INVALID_REFERENCE', 'Check the supplied fields and referenced category.');
    fail(res, 503, 'SERVICE_UNAVAILABLE', 'The request could not be completed.');
  });
  return app;
}
export function supabaseAuth(env) {
  const url = env.SUPABASE_URL || env.NEXT_PUBLIC_SUPABASE_URL;
  const key = env.SUPABASE_PUBLISHABLE_KEY || env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
  if (!url || !key || new URL(url).protocol !== 'https:') throw new Error('Set the Supabase HTTPS URL and publishable key.');
  return createClient(url, key, { auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false } }).auth;
}
