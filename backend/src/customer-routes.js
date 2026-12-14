import express from 'express';
import {verifySupabaseSession} from './session.js';
import {customerPurchases} from './customer-portal.js';
import { randomInt } from 'node:crypto';

const fail = (res, status, code, message) => res.status(status).json({ error: { code, message } });
const id = () => 'ORD-' + String(randomInt(1000000)).padStart(6, '0');
const customerId = () => 'CUS-' + String(randomInt(10000)).padStart(4, '0');
const requestError = (status, message) => Object.assign(new Error(message), { customerError: true, status });

export function customerRouter(db, auth) {
  const router = express.Router();
  router.use(verifySupabaseSession(auth));
  router.use(async (req, res, next) => {
    if (Object.keys(req.query).length) return fail(res,400,'INVALID_QUERY','Query parameters are not supported.');
    const employeeLink = await db.query('SELECT 1 FROM public.employee_auth_link WHERE auth_user_id=$1', [req.authUser.id]);
    if (employeeLink.rows.length) return fail(res, 403, 'EMPLOYEE_ACCOUNT', 'This is a staff account. Use the staff sign-in page.');
    const linked = await db.query(`SELECT c.customer_id,c.customer_name,c.contact_no
      FROM public.customer_auth_link l JOIN public.customer c USING(customer_id)
      WHERE l.auth_user_id=$1`, [req.authUser.id]);
    req.customer = linked.rows[0] || null;
    next();
  });
  router.use(express.json({ limit: '8kb' }));
  router.get('/catalog', async (_req, res) => {
    const { rows } = await db.query(`SELECT s.size_id,s.size_name,s.unit_price,
      COALESCE(i.available_stock,0)::int AS available_eggs,
      FLOOR(COALESCE(i.available_stock,0)/30)::int AS available_trays
      FROM public.egg_size s LEFT JOIN LATERAL (
        SELECT available_stock FROM public.inventory WHERE size_id=s.size_id ORDER BY inventory_date DESC LIMIT 1
      ) i ON true ORDER BY s.size_id`);
    res.json({ products: rows, eggs_per_tray: 30 });
  });
  router.post('/register', async (req, res) => {
    if (!req.authUser.email_confirmed_at || !req.authUser.email) return fail(res,403,'EMAIL_UNCONFIRMED','Confirm your email before completing your profile.');
    if (!req.body || Object.keys(req.body).some(key=>!['customer_name','contact_no'].includes(key))) return fail(res,400,'INVALID_PROFILE','Supply only your name and mobile number.');
    if (req.customer) return res.status(200).json({ customer: req.customer });
    const name = typeof req.body?.customer_name === 'string' ? req.body.customer_name.trim() : '';
    const phone = req.body?.contact_no;
    if (!name || [...name].length > 50 || /[\u0000-\u001f\u007f]/.test(name)) return fail(res, 400, 'INVALID_PROFILE', 'Enter a name between 1 and 50 characters.');
    if (typeof phone !== 'string' || !/^09\d{9}$/.test(phone)) return fail(res, 400, 'INVALID_PROFILE', 'Enter an 11-digit Philippine mobile number beginning with 09.');
    const customer = await db.write(async client => {
      await client.query('SELECT pg_advisory_xact_lock(140016)');
      const staff = await client.query('SELECT 1 FROM public.employee_auth_link WHERE auth_user_id=$1 FOR SHARE',[req.authUser.id]);
      if (staff.rows.length) throw requestError(403,'Staff accounts cannot register as customers.');
      const existing = (await client.query('SELECT c.customer_id,c.customer_name,c.contact_no FROM public.customer_auth_link l JOIN public.customer c USING(customer_id) WHERE l.auth_user_id=$1 FOR UPDATE', [req.authUser.id])).rows[0];
      if (existing) return existing;
      let row;
      for (let attempt=0; attempt<10 && !row; attempt++) {
        row = (await client.query(`INSERT INTO public.customer(customer_id,customer_name,contact_no)
          VALUES($1,$2,$3) ON CONFLICT(customer_id) DO NOTHING RETURNING customer_id,customer_name,contact_no`, [customerId(),name,phone])).rows[0];
      }
      if (!row) throw new Error('Could not allocate a customer number. Try again.');
      await client.query('INSERT INTO public.customer_auth_link(auth_user_id,customer_id) VALUES($1,$2)', [req.authUser.id,row.customer_id]);
      return row;
    });
    req.customer = customer;
    res.status(201).json({ customer });
  });
  router.use((req, res, next) => req.customer ? next() : fail(res, 403, 'CUSTOMER_PROFILE_REQUIRED', 'Complete your customer profile before continuing.'));
  router.get('/me', async (req, res) => res.json({customer:req.customer,purchases:await customerPurchases(db,req.authUser.id,req.customer.customer_id),limit:100}));
  router.get('/orders', async (req, res) => {
    const { rows } = await db.query(`SELECT o.order_id,(o.created_at AT TIME ZONE 'Asia/Manila')::date::text AS created_at,o.status,o.notes,o.total_amount::text,
      json_agg(json_build_object('size_id',d.size_id,'size_name',s.size_name,'trays',d.trays,'eggs',d.quantity_eggs,'unit_price',d.unit_price::text,'line_total',d.line_total::text) ORDER BY d.size_id) AS items
      FROM public.customer_order o JOIN public.customer_order_detail d USING(order_id) JOIN public.egg_size s USING(size_id)
      WHERE o.customer_id=$1 AND EXISTS (SELECT 1 FROM public.customer_auth_link l WHERE l.customer_id=o.customer_id AND l.auth_user_id=$2) GROUP BY o.order_id ORDER BY o.created_at DESC LIMIT 100`, [req.customer.customer_id,req.authUser.id]);
    res.json({ orders: rows });
  });
  router.post('/orders', async (req, res) => {
    if (!req.body || Object.keys(req.body).some(key=>!['items','notes'].includes(key))) return fail(res,400,'INVALID_ORDER','Supply only order items and notes.');
    const items = req.body.items;
    const notes = req.body?.notes == null ? null : (typeof req.body.notes === 'string' ? req.body.notes.trim() : false);
    if (notes === false || !Array.isArray(items) || !items.length || items.length > 4 || (notes && notes.length > 250)) return fail(res, 400, 'INVALID_ORDER', 'Choose at least one egg size. Notes must be 250 characters or fewer.');
    const seen = new Set();
    for (const item of items) {
      if (!item || Object.keys(item).some(key=>!['size_id','trays'].includes(key)) || typeof item.size_id!=='string' || !/^SZ0[1-4]$/.test(item.size_id) || seen.has(item.size_id) || !Number.isInteger(item.trays) || item.trays < 1 || item.trays > 1000)
        return fail(res, 400, 'INVALID_ORDER', 'Each egg size must be unique and have a whole-number tray quantity.');
      seen.add(item.size_id);
    }
    const order = await db.write(async client => {
      const link = await client.query('SELECT customer_id FROM public.customer_auth_link WHERE auth_user_id=$1 AND customer_id=$2 FOR SHARE',[req.authUser.id,req.customer.customer_id]);
      if (!link.rows.length) throw requestError(403,'Your customer profile is unavailable.');
      const priced = []; let cents = 0;
      for (const item of items) {
        const product = (await client.query(`SELECT s.size_id,s.size_name,s.unit_price,COALESCE(i.available_stock,0)::int AS stock
          FROM public.egg_size s LEFT JOIN LATERAL (SELECT available_stock FROM public.inventory WHERE size_id=s.size_id ORDER BY inventory_date DESC LIMIT 1) i ON true
          WHERE s.size_id=$1 FOR SHARE OF s`, [item.size_id])).rows[0];
        if (!product) throw requestError(400, 'An egg size is no longer available.');
        const quantity = item.trays * 30;
        if (quantity > product.stock) throw requestError(409, `${product.size_name} does not have enough stock for ${item.trays} tray(s).`);
        const unitCents = Math.round(Number(product.unit_price) * 100);
        cents += unitCents * quantity;
        priced.push({ ...item, ...product, quantity, line_total: (unitCents * quantity / 100).toFixed(2) });
      }
      if (cents > 999999999) throw requestError(400, 'Order total is too large.');
      let orderId;
      for (let attempt=0; attempt<10 && !orderId; attempt++) {
        const candidate = id();
        const inserted = await client.query(`INSERT INTO public.customer_order(order_id,customer_id,status,notes,total_amount)
          VALUES($1,$2,'Pending',$3,$4) ON CONFLICT(order_id) DO NOTHING RETURNING order_id`, [candidate,req.customer.customer_id,notes,(cents/100).toFixed(2)]);
        orderId = inserted.rows[0]?.order_id;
      }
      if (!orderId) throw requestError(409, 'Could not allocate an order number. Try again.');
      await client.query(`INSERT INTO public.customer_order_status_history(order_id,status,changed_by,changed_at) VALUES($1,'Pending',NULL,now())`, [orderId]);
      for (const item of priced) await client.query(`INSERT INTO public.customer_order_detail(order_id,size_id,trays,quantity_eggs,unit_price,line_total)
        VALUES($1,$2,$3,$4,$5,$6)`, [orderId,item.size_id,item.trays,item.quantity,item.unit_price,item.line_total]);
      return { order_id: orderId, status: 'Pending', total_amount: (cents/100).toFixed(2), items: priced.map(({size_id,size_name,trays,quantity,unit_price,line_total})=>({size_id,size_name,trays,eggs:quantity,unit_price,line_total})) };
    });
    res.status(201).json({ order });
  });
  router.use((err, _req, res, next) => err.customerError ? fail(res, err.status, 'CUSTOMER_REQUEST_FAILED', err.message) : next(err));
  return router;
}
