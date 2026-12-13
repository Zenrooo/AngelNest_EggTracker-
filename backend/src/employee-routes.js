import express from 'express';

export const employeePositions = ['Farm Manager', 'Accountant', 'Sales Staff', 'Inventory Staff', 'Farm Worker'];
const columns = 'employee_id,fname,mname,lname,position,contact_no,status';
const summaryColumns = 'employee_id,fname,lname,position,status';
const invalid = message => Object.assign(new Error(message), { employeeError: true, status: 400, code: 'INVALID_EMPLOYEE' });
function employeeValues(body, creating) {
  const allowed = ['fname', 'mname', 'lname', 'position', 'contact_no', 'status'];
  if (!body || typeof body !== 'object' || Array.isArray(body) || !Object.keys(body).length ||
      Object.keys(body).some(key => !allowed.includes(key))) throw invalid('Supply only supported employee profile fields.');
  const values = {};
  for (const key of ['fname', 'mname', 'lname']) {
    if (!Object.hasOwn(body, key)) {
      if (creating && key !== 'mname') throw invalid('First and last names are required.');
      continue;
    }
    if (key === 'mname' && body[key] === null) { values[key] = null; continue; }
    if (typeof body[key] !== 'string' || !body[key].trim() || [...body[key].trim()].length > 20 ||
        /[\u0000-\u001f\u007f]/.test(body[key])) throw invalid('Names must contain 1 to 20 characters without control characters.');
    values[key] = body[key].trim();
  }
  for (const [key, choices] of [['position', employeePositions], ['status', ['Active', 'Inactive']]]) {
    if (creating || Object.hasOwn(body, key)) {
      if (!choices.includes(body[key])) throw invalid('Supply a recognized employee position and Active or Inactive status.');
      values[key] = body[key];
    }
  }
  if (Object.hasOwn(body, 'contact_no')) {
    if (body.contact_no !== null && (typeof body.contact_no !== 'string' || !/^09\d{9}$/.test(body.contact_no)))
      throw invalid('Contact number must be null or an 11-digit string beginning with 09.');
    values.contact_no = body.contact_no;
  }
  return values;
}
async function administrationWrite(db, actor, work) {
  return db.write(async client => {
    await client.query('SELECT pg_advisory_xact_lock(140016)');
    // Recheck after waiting for other administrators, who may have changed this role.
    const { rows } = await client.query('SELECT position,status FROM public.employee WHERE employee_id=$1 FOR SHARE', [actor.employee_id]);
    if (rows.length !== 1 || rows[0].position !== 'Farm Manager' || rows[0].status !== 'Active')
      throw Object.assign(new Error('Active Farm Manager access is required.'), { employeeError: true, status: 403, code: 'FORBIDDEN' });
    return work(client);
  });
}

// Mounted after the verified-session middleware and Farm Manager permission check.
export function employeeRouter(db) {
  const router = express.Router();
  router.use((req, res, next) => {
    if (['POST', 'PATCH'].includes(req.method) && !req.is('application/json'))
      return res.status(415).json({ error: { code: 'JSON_REQUIRED', message: 'Send application/json.' } });
    next();
  });
  router.use(express.json({ limit: '8kb' }));
  router.param('employeeId', (_req, _res, next, id) => {
    if (!/^EMP-\d{4}$/.test(id)) throw invalid('Use an employee ID in the format EMP-0000.');
    next();
  });
  // account_linked lets the manager see which records already have a login (no Auth details exposed).
  router.get('/', async (_req, res) => res.json({ users: (await db.query('SELECT ' + summaryColumns.split(',').map(c => 'e.' + c).join(',') +
    ',EXISTS (SELECT 1 FROM public.employee_auth_link l WHERE l.employee_id=e.employee_id) AS account_linked FROM public.employee e ORDER BY e.employee_id LIMIT 500')).rows }));
  router.get('/:employeeId', async (req, res) => {
    const row = (await db.query('SELECT ' + columns + ' FROM public.employee WHERE employee_id=$1', [req.params.employeeId])).rows[0];
    if (!row) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Employee not found.' } });
    res.json({ user: row });
  });
  router.post('/', async (req, res) => {
    const values = employeeValues(req.body, true);
    const employee = await administrationWrite(db, req.employee, async client => {
      for (let attempt = 0; attempt < 3; attempt++) {
        const { rows } = await client.query(`INSERT INTO public.employee(employee_id,fname,mname,lname,position,contact_no,status)
          SELECT candidate,$1,$2,$3,$4,$5,$6 FROM (
            SELECT 'EMP-' || lpad(n::text,4,'0') AS candidate FROM generate_series(0,9999) AS n
          ) candidates
          WHERE NOT EXISTS (SELECT 1 FROM public.employee WHERE employee_id=candidate)
          ORDER BY candidate LIMIT 1 ON CONFLICT(employee_id) DO NOTHING RETURNING ${columns}`,
        [values.fname, values.mname ?? null, values.lname, values.position, values.contact_no ?? null, values.status]);
        if (rows.length) return rows[0];
      }
      throw Object.assign(new Error('No employee ID could be allocated. Refresh and try again.'), { employeeError: true, status: 409, code: 'EMPLOYEE_ID_UNAVAILABLE' });
    });
    res.location('/api/employees/' + employee.employee_id).status(201).json({ user: employee });
  });
  router.patch('/:employeeId', async (req, res) => {
    const values = employeeValues(req.body, false);
    if (req.params.employeeId === req.employee.employee_id &&
        ((values.position !== undefined && values.position !== 'Farm Manager') || values.status === 'Inactive'))
      return res.status(409).json({ error: { code: 'SELF_ACCESS_CHANGE', message: 'You cannot revoke your own manager access.' } });
    const names = Object.keys(values);
    const row = await administrationWrite(db, req.employee, async client => (await client.query(
      'UPDATE public.employee SET ' + names.map((name, index) => name + '=$' + (index + 2)).join(',') +
      ' WHERE employee_id=$1 RETURNING ' + columns, [req.params.employeeId, ...Object.values(values)])).rows[0]);
    if (!row) return res.status(404).json({ error: { code: 'NOT_FOUND', message: 'Employee not found.' } });
    res.json({ user: row });
  });
  router.use((error, _req, res, next) => {
    if (!error.employeeError) return next(error);
    res.status(error.status).json({ error: { code: error.code, message: error.message } });
  });
  return router;
}

