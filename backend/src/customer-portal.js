import express from 'express';

const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });
const saleSql = `SELECT s.sale_no,s.sale_date::text,s.sale_type,s.total_amount,json_agg(json_build_object('size_id',d.size_id,'quantity',d.quantity_sold,'unit_price',d.unit_price,'line_total',d.line_total) ORDER BY d.size_id) AS lines FROM public.sale s JOIN public.sale_detail d USING(sale_no)`;

// Customer side. Mounted BEFORE the staff auth check, so a customer's token is never
// treated as an employee. Every query is pinned to the customer linked to the token.
export function customerPortalRouter(db, auth) {
  const r = express.Router();
  r.use(async (req, res, next) => {
    const match = /^Bearer ([^\s]{20,8192})$/.exec(req.get('authorization') || '');
    if (!match) return fail(res, 401, 'UNAUTHORIZED', 'Sign in to view your account.');
    let result;
    try { result = await auth.getUser(match[1]); }
    catch { return fail(res, 503, 'AUTH_UNAVAILABLE', 'Authentication service is unavailable.'); }
    if (result.error?.name === 'AuthRetryableFetchError' || result.error?.status >= 500)
      return fail(res, 503, 'AUTH_UNAVAILABLE', 'Authentication service is unavailable.');
    if (result.error || !result.data?.user) return fail(res, 401, 'UNAUTHORIZED', 'Your session is invalid or expired. Sign in again.');
    const { rows } = await db.query(`SELECT c.customer_id, c.customer_name, c.contact_no
      FROM public.customer_auth_link l JOIN public.customer c ON c.customer_id = l.customer_id
      WHERE l.auth_user_id = $1`, [result.data.user.id]);
    if (rows.length !== 1) return fail(res, 403, 'CUSTOMER_ACCESS_DENIED', 'This account is not linked to a customer record.');
    req.customer = rows[0];
    next();
  });
  r.get('/me', (req, res) => res.json({ customer: req.customer }));
  r.get('/sales', async (req, res) => res.json({
    sales: (await db.query(saleSql + ' WHERE s.customer_id = $1 GROUP BY s.sale_no ORDER BY s.sale_date DESC, s.sale_no LIMIT 200', [req.customer.customer_id])).rows,
  }));
  return r;
}

// Staff side: sales staff or the manager create the customer's login. Mounted after the staff auth check.
export function customerAccountRouter(db, admin) {
  const r = express.Router();
  const staff = (req, res, next) => ['Farm Manager', 'Sales Staff'].includes(req.employee.position)
    ? next() : fail(res, 403, 'FORBIDDEN', 'Your employee role cannot manage customer logins.');
  const validId = (req, res, next) => /^CUS-\d{4}$/.test(req.params.customerId)
    ? next() : fail(res, 400, 'INVALID_CUSTOMER_ID', 'Use a customer ID in the format CUS-0000.');
  r.get('/customers/:customerId/account', staff, validId, async (req, res) => {
    const row = (await db.query('SELECT login_email FROM public.customer_auth_link WHERE customer_id = $1', [req.params.customerId])).rows[0];
    res.json({ account: row ? { login_email: row.login_email } : null });
  });
  r.post('/customers/:customerId/account', staff, validId, express.json({ limit: '4kb' }), async (req, res) => {
    const { email, password, ...extra } = req.body || {};
    const normalized = typeof email === 'string' ? email.trim().toLowerCase() : '';
    if (Object.keys(extra).length || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(normalized) || normalized.length > 254)
      return fail(res, 400, 'INVALID_ACCOUNT', 'Enter a valid email address.');
    if (typeof password !== 'string' || password.length < 10 || password.length > 72)
      return fail(res, 400, 'INVALID_ACCOUNT', 'The temporary password must be 10 to 72 characters.');
    if (!admin) return fail(res, 503, 'ACCOUNTS_UNAVAILABLE', 'Customer logins are not configured. Set SUPABASE_SECRET_KEY on the server.');
    const id = req.params.customerId;
    if (!(await db.query('SELECT 1 FROM public.customer WHERE customer_id = $1', [id])).rowCount)
      return fail(res, 404, 'CUSTOMER_NOT_FOUND', 'Customer not found.');
    if ((await db.query('SELECT 1 FROM public.customer_auth_link WHERE customer_id = $1', [id])).rowCount)
      return fail(res, 409, 'ACCOUNT_EXISTS', 'This customer already has a login.');
    let created;
    try { created = await admin.createUser({ email: normalized, password, email_confirm: true }); }
    catch { return fail(res, 503, 'AUTH_UNAVAILABLE', 'Authentication service is unavailable.'); }
    if (created.error || !created.data?.user?.id)
      return created.error?.code === 'email_exists'
        ? fail(res, 409, 'EMAIL_EXISTS', 'That email address already has an account.')
        : fail(res, 400, 'ACCOUNT_REJECTED', 'The login could not be created. Check the email and password.');
    const userId = created.data.user.id;
    try {
      await db.write(client => client.query(
        'INSERT INTO public.customer_auth_link(auth_user_id, customer_id, login_email, created_by) VALUES($1,$2,$3,$4)',
        [userId, id, normalized, req.employee.employee_id]));
    } catch (error) {
      try { await admin.deleteUser(userId); } catch { /* best effort: avoid an orphaned login */ }
      if (error.code === '23505') return fail(res, 409, 'ACCOUNT_EXISTS', 'This customer already has a login.');
      return fail(res, 503, 'SERVICE_UNAVAILABLE', 'The login could not be saved. Try again.');
    }
    res.status(201).json({ account: { login_email: normalized } });
  });
  return r;
}
