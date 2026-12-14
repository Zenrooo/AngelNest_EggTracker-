import express from 'express';
import { randomInt } from 'node:crypto';
const id = prefix => prefix + '-' + String(randomInt(1000000)).padStart(6, '0');
const error = (status, message) => Object.assign(new Error(message), { status, farmError:true });
const requireRole = roles => (req, _res, next) => {
  if (!roles.includes(req.employee.position)) throw error(403, 'Your employee role cannot perform this operation.');
  next();
};
const manager = requireRole(['Farm Manager']);
const productionRole = requireRole(['Farm Manager','Farm Worker']);
const salesRole = requireRole(['Farm Manager','Sales Staff']);
const readSales = requireRole(['Farm Manager','Sales Staff','Accountant']);
const today = () => new Intl.DateTimeFormat('en-CA', {timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
function fields(body, allowed) {
  if (!body || Array.isArray(body) || Object.keys(body).some(k => !allowed.includes(k))) throw error(400,'Use only the documented JSON fields.');
}
function currentDate(value) { if(value !== today()) throw error(400,'Stock writes must use today’s date in Asia/Manila. Historical records remain read-only.'); }

function customerValues(body,creating) {
  fields(body,['customer_name','contact_no']);
  if(typeof body!=='object' || Object.keys(body).length===0)
    throw error(400,'Supply customer_name or contact_no.');
  const values={};
  if(creating || Object.hasOwn(body,'customer_name')){
    if(typeof body.customer_name!=='string' || !body.customer_name.trim() ||
       [...body.customer_name.trim()].length>50 || /[\u0000-\u001f\u007f]/.test(body.customer_name))
      throw error(400,'Customer name must contain 1 to 50 characters without control characters.');
    values.customer_name=body.customer_name.trim();
  }
  if(Object.hasOwn(body,'contact_no')){
    if(body.contact_no!==null && (typeof body.contact_no!=='string' || !/^09\d{9}$/.test(body.contact_no)))
      throw error(400,'Contact number must be null or an 11-digit string beginning with 09.');
    values.contact_no=body.contact_no;
  }
  return values;
}
function lines(value) {
  if (!Array.isArray(value) || value.length < 1 || value.length > 4) throw error(400,'Supply one to four size quantities.');
  const seen = new Set();
  for (const item of value) {
    fields(item,['size_id','quantity']);
    if(!/^SZ0[1-4]$/.test(item.size_id) || seen.has(item.size_id) || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 1000000) throw error(400,'Each size must be unique with a positive whole-egg quantity up to 1000000.');
    seen.add(item.size_id);
  }
  return [...value].sort((a,b)=>a.size_id.localeCompare(b.size_id));
}
// Serialize all application stock writes; lock latest stock rows as well.
// Locks and transaction commit cover both the business document and inventory.
export async function stock(client, size, date, produced, sold, employee) {
  const latest = (await client.query('SELECT *,inventory_date::text AS stock_date FROM public.inventory WHERE size_id=$1 ORDER BY inventory_date DESC LIMIT 1 FOR UPDATE',[size])).rows[0];
  if (latest) {
    const day = latest.stock_date;
    if (day > date) throw error(409,'A newer inventory snapshot exists. Review stock dates.');
    if (day === date) {
      if(latest.available_stock + produced - sold < 0 || latest.quantity_produced + produced < 0 || latest.quantity_sold + sold < 0) throw error(409,'Insufficient stock or inconsistent inventory counters.');
      await client.query('UPDATE public.inventory SET quantity_produced=quantity_produced+$2,quantity_sold=quantity_sold+$3,available_stock=available_stock+$2-$3,employee_id=$4 WHERE inventory_id=$1',[latest.inventory_id,produced,sold,employee]);
      return;
    }
  }
  const starting = latest?.available_stock || 0;
  if(starting + produced - sold < 0 || produced < 0 || sold < 0) throw error(409,'Insufficient stock or a missing current inventory snapshot.');
  await client.query('INSERT INTO public.inventory(inventory_id,inventory_date,size_id,starting_stock,quantity_produced,quantity_sold,available_stock,employee_id) VALUES($1,$2,$3,$4,$5,$6,$7,$8)',[id('INV'),date,size,starting,produced,sold,starting+produced-sold,employee]);
}
export async function locked(db, fn) { return db.write(async client => { await client.query('SELECT pg_advisory_xact_lock(140014)'); return fn(client); }); }
export function farmRouter(db) {
  const r=express.Router();
  r.use((req,_res,next)=> { if(['POST','PUT','PATCH'].includes(req.method) && !req.is('application/json')) throw error(415,'Send application/json.'); next(); });
  r.use(express.json({limit:'16kb'}));
  r.get('/dashboard',async(req,res)=>{
    const row=(await db.query(`SELECT
      (SELECT COALESCE(sum(quantity),0)::text FROM public.production_detail) AS produced,
      (SELECT COALESCE(sum(available_stock),0)::text FROM (SELECT DISTINCT ON(size_id) available_stock FROM public.inventory ORDER BY size_id,inventory_date DESC) i) AS available,
      (SELECT COALESCE(sum(available_stock / 30),0)::text FROM (SELECT DISTINCT ON(size_id) available_stock FROM public.inventory ORDER BY size_id,inventory_date DESC) i) AS full_trays,
      (SELECT COALESCE(sum(available_stock % 30),0)::text FROM (SELECT DISTINCT ON(size_id) available_stock FROM public.inventory ORDER BY size_id,inventory_date DESC) i) AS loose_eggs,
      (SELECT COALESCE(sum(quantity_sold),0)::text FROM public.sale_detail) AS eggs_sold,
      (SELECT COALESCE(sum(total_amount),0)::text FROM public.sale) AS revenue,
      (SELECT COALESCE(sum(amount),0)::text FROM public.expense) AS expenses`)).rows[0];
    if(!['Farm Manager','Accountant','Sales Staff'].includes(req.employee.position)){delete row.eggs_sold;delete row.revenue;}
    if(!['Farm Manager','Accountant'].includes(req.employee.position))delete row.expenses;
    // Revenue only counts completed sales. Open customer orders are shown separately to order managers.
    if(['Farm Manager','Sales Staff'].includes(req.employee.position)){
      const installed=(await db.query("SELECT to_regclass('public.customer_order') IS NOT NULL AS ok")).rows[0].ok;
      if(installed)row.open_orders=(await db.query("SELECT count(*)::text AS n FROM public.customer_order WHERE status IN ('Pending','Confirmed')")).rows[0].n;
    }
    res.json({summary:row});
  });
  const productionSql = `SELECT p.production_id,p.production_date::text,p.employee_id,json_agg(json_build_object('size_id',d.size_id,'quantity',d.quantity) ORDER BY d.size_id) AS lines FROM public.production p JOIN public.production_detail d USING(production_id)`;
  r.get('/eggs',async (_req,res)=>res.json({eggs:(await db.query(productionSql+' GROUP BY p.production_id ORDER BY p.production_date DESC,p.production_id LIMIT 500')).rows}));
  r.get('/eggs/:id',async(req,res)=>{const row=(await db.query(productionSql+' WHERE p.production_id=$1 GROUP BY p.production_id',[req.params.id])).rows[0];if(!row)throw error(404,'Production batch not found.');res.json({egg:row});});
  r.post('/eggs',productionRole,async(req,res)=>{
    fields(req.body,['production_date','lines']);currentDate(req.body.production_date);const items=lines(req.body.lines);
    const production_id=await locked(db,async client=>{
      const key=id('PRD');await client.query('INSERT INTO public.production(production_id,production_date,employee_id) VALUES($1,$2,$3)',[key,req.body.production_date,req.employee.employee_id]);
      for(const item of items){await client.query('INSERT INTO public.production_detail(production_id,size_id,quantity) VALUES($1,$2,$3)',[key,item.size_id,item.quantity]);await stock(client,item.size_id,req.body.production_date,item.quantity,0,req.employee.employee_id);}
      return key;
    });res.location('/api/eggs/'+production_id).status(201).json({egg:{production_id,production_date:req.body.production_date,lines:items,employee_id:req.employee.employee_id}});
  });
  r.delete('/eggs/:id',manager,async(req,res)=>{
    await locked(db,async client=>{
      const row=(await client.query('SELECT production_date::text FROM public.production WHERE production_id=$1 FOR UPDATE',[req.params.id])).rows[0];if(!row)throw error(404,'Production batch not found.');currentDate(row.production_date);
      const details=(await client.query('SELECT size_id,quantity FROM public.production_detail WHERE production_id=$1 ORDER BY size_id',[req.params.id])).rows;
      for(const item of details)await stock(client,item.size_id,row.production_date,-item.quantity,0,req.employee.employee_id);
      await client.query('DELETE FROM public.production WHERE production_id=$1',[req.params.id]);
    });res.status(204).end();
  });
  r.put('/eggs/:id',manager,async(req,res)=>{
    fields(req.body,['production_date','lines']);currentDate(req.body.production_date);const replacement=lines(req.body.lines);
    await locked(db,async client=>{
      const row=(await client.query('SELECT production_date::text FROM public.production WHERE production_id=$1 FOR UPDATE',[req.params.id])).rows[0];
      if(!row)throw error(404,'Production batch not found.');currentDate(row.production_date);
      const previous=(await client.query('SELECT size_id,quantity FROM public.production_detail WHERE production_id=$1',[req.params.id])).rows;
      const sizes=[...new Set([...previous,...replacement].map(item=>item.size_id))].sort();
      for(const size of sizes) {
        const delta=(replacement.find(item=>item.size_id===size)?.quantity||0)-(previous.find(item=>item.size_id===size)?.quantity||0);
        if(delta)await stock(client,size,row.production_date,delta,0,req.employee.employee_id);
      }
      await client.query('DELETE FROM public.production_detail WHERE production_id=$1',[req.params.id]);
      for(const item of replacement)await client.query('INSERT INTO public.production_detail(production_id,size_id,quantity) VALUES($1,$2,$3)',[req.params.id,item.size_id,item.quantity]);
    });res.json({egg:{production_id:req.params.id,production_date:req.body.production_date,lines:replacement}});
  });
  r.get('/trays',async(_req,res)=>res.json({trays:(await db.query('SELECT DISTINCT ON(size_id) size_id,inventory_date::text,available_stock / 30 AS full_tray_equivalents,available_stock % 30 AS remaining_eggs FROM public.inventory ORDER BY size_id,inventory_date DESC')).rows,eggs_per_tray:30,meaning:'Computed availability; no packing history is stored.'}));
  const saleSql=`SELECT s.sale_no,s.sale_date::text,s.sale_type,s.customer_id,s.employee_id,s.total_amount,json_agg(json_build_object('size_id',d.size_id,'quantity',d.quantity_sold,'unit_price',d.unit_price,'line_total',d.line_total) ORDER BY d.size_id) AS lines FROM public.sale s JOIN public.sale_detail d USING(sale_no)`;
  r.get('/sales/:id',readSales,async(req,res)=>{const row=(await db.query(saleSql+' WHERE s.sale_no=$1 GROUP BY s.sale_no',[req.params.id])).rows[0];if(!row)throw error(404,'Sale not found.');res.json({sale:row});});
  r.get('/orders',readSales,async(_req,res)=>res.json({orders:(await db.query(saleSql+" WHERE s.sale_type='Online' GROUP BY s.sale_no ORDER BY s.sale_date DESC,s.sale_no LIMIT 500")).rows,meaning:'Completed online sales only; pending orders are not represented.'}));
  r.post(['/sales','/orders'],salesRole,async(req,res)=>{
    fields(req.body,['sale_date','sale_type','customer_id','lines']);currentDate(req.body.sale_date);const items=lines(req.body.lines);
    const saleType=req.path==='/orders'?'Online':req.body.sale_type;
    if(!['Walk-in','Online'].includes(saleType))throw error(400,'Select Walk-in or Online.');
    if(req.body.customer_id!=null && !/^CUS-\d{4}$/.test(req.body.customer_id))throw error(400,'Invalid customer ID.');
    if(saleType==='Online' && !req.body.customer_id)throw error(400,'An online sale requires an existing customer ID.');
    const sale=await locked(db,async client=>{
      const priced=[];let cents=0;
      for(const item of items){const size=(await client.query('SELECT unit_price FROM public.egg_size WHERE size_id=$1 FOR SHARE',[item.size_id])).rows[0];if(!size)throw error(400,'Unknown egg size.');const unit=Math.round(Number(size.unit_price)*100);cents+=unit*item.quantity;priced.push({...item,unit_price:size.unit_price,line_total:(unit*item.quantity/100).toFixed(2)});}
      if(cents>999999999)throw error(400,'Sale exceeds the database amount limit.');
      const sale_no=id('SAL');await client.query('INSERT INTO public.sale(sale_no,sale_date,sale_type,customer_id,employee_id,total_amount) VALUES($1,$2,$3,$4,$5,$6)',[sale_no,req.body.sale_date,saleType,req.body.customer_id||null,req.employee.employee_id,(cents/100).toFixed(2)]);
      for(const item of priced){await stock(client,item.size_id,req.body.sale_date,0,item.quantity,req.employee.employee_id);await client.query('INSERT INTO public.sale_detail(sale_no,size_id,quantity_sold,unit_price,line_total) VALUES($1,$2,$3,$4,$5)',[sale_no,item.size_id,item.quantity,item.unit_price,item.line_total]);}
      return {sale_no,sale_date:req.body.sale_date,sale_type:saleType,total_amount:(cents/100).toFixed(2),lines:priced};
    });res.location('/api/sales/'+sale.sale_no).status(201).json({sale});
  });
  r.delete('/sales/:id',manager,async(req,res)=>{
    await locked(db,async client=>{
      const sale=(await client.query('SELECT sale_date::text FROM public.sale WHERE sale_no=$1 FOR UPDATE',[req.params.id])).rows[0];
      if(!sale)throw error(404,'Sale not found.');currentDate(sale.sale_date);
      const details=(await client.query('SELECT size_id,quantity_sold FROM public.sale_detail WHERE sale_no=$1 ORDER BY size_id',[req.params.id])).rows;
      for(const item of details)await stock(client,item.size_id,sale.sale_date,0,-item.quantity_sold,req.employee.employee_id);
      await client.query('DELETE FROM public.sale WHERE sale_no=$1',[req.params.id]);
    });res.status(204).end();
  });
  r.get('/customers',readSales,async(req,res)=>{
    const search=req.query.search;
    if(search!==undefined && (typeof search!=='string' || !search.trim() || [...search.trim()].length>50 || /[\u0000-\u001f\u007f]/.test(search)))
      throw error(400,'Search must contain 1 to 50 characters without control characters.');
    // strpos treats SQL wildcard characters as ordinary text.
    const where=search===undefined?'':' WHERE strpos(lower(customer_id),lower($1))>0 OR strpos(lower(customer_name),lower($1))>0';
    const values=search===undefined?[]:[search.trim()];
    res.json({customers:(await db.query('SELECT customer_id,customer_name FROM public.customer'+where+' ORDER BY customer_id LIMIT 500',values)).rows});
  });
  r.param('customerId',(_req,_res,next,value)=>{
    if(!/^CUS-\d{4}$/.test(value))throw error(400,'Use a customer ID in the format CUS-0000.');
    next();
  });
  // Read-only purchase history (completed sales) for one customer. Staff with sales-view access only.
  r.get('/customers/:customerId/sales',readSales,async(req,res)=>{
    const exists=(await db.query('SELECT 1 FROM public.customer WHERE customer_id=$1',[req.params.customerId])).rows.length;
    if(!exists)throw error(404,'Customer not found.');
    const {rows}=await db.query(`SELECT s.sale_no,s.sale_date::text,s.sale_type,s.total_amount::text,
      json_agg(json_build_object('size_id',d.size_id,'size_name',z.size_name,'quantity',d.quantity_sold,'line_total',d.line_total::text) ORDER BY d.size_id) AS lines
      FROM public.sale s JOIN public.sale_detail d USING(sale_no) JOIN public.egg_size z ON z.size_id=d.size_id
      WHERE s.customer_id=$1 GROUP BY s.sale_no ORDER BY s.sale_date DESC,s.sale_no DESC LIMIT 200`,[req.params.customerId]);
    res.json({sales:rows,limit:200});
  });
  r.get('/customers/:customerId',salesRole,async(req,res)=>{
    const row=(await db.query('SELECT customer_id,customer_name,contact_no FROM public.customer WHERE customer_id=$1',[req.params.customerId])).rows[0];
    if(!row)throw error(404,'Customer not found.');
    res.json({customer:row});
  });
  r.post('/customers',salesRole,async(req,res)=>{
    const values=customerValues(req.body,true);
    const row=await db.write(async client=>{
      // All customer creators share this transaction lock. The primary key and
      // ON CONFLICT also protect against writers outside this application.
      await client.query('SELECT pg_advisory_xact_lock(140015)');
      for(let attempt=0;attempt<3;attempt++){
        const result=await client.query(`INSERT INTO public.customer(customer_id,customer_name,contact_no)
          SELECT candidate,$1,$2 FROM (
            SELECT 'CUS-' || lpad(n::text,4,'0') AS candidate
            FROM generate_series(0,9999) AS n
          ) candidates
          WHERE NOT EXISTS (SELECT 1 FROM public.customer WHERE customer_id=candidate)
          ORDER BY candidate LIMIT 1
          ON CONFLICT(customer_id) DO NOTHING
          RETURNING customer_id,customer_name,contact_no`,[values.customer_name,values.contact_no??null]);
        if(result.rows.length)return result.rows[0];
      }
      throw Object.assign(error(409,'No customer ID could be allocated. Refresh and try again.'),{publicCode:'CUSTOMER_ID_UNAVAILABLE'});
    });
    res.location('/api/customers/'+row.customer_id).status(201).json({customer:row});
  });
  r.patch('/customers/:customerId',salesRole,async(req,res)=>{
    const values=customerValues(req.body,false);
    const columns=Object.keys(values);
    const params=Object.values(values);
    const assignments=columns.map((column,index)=>column+'=$'+(index+2)).join(',');
    const row=await db.write(async client=>(await client.query(
      'UPDATE public.customer SET '+assignments+' WHERE customer_id=$1 RETURNING customer_id,customer_name,contact_no',
      [req.params.customerId,...params])).rows[0]);
    if(!row)throw error(404,'Customer not found.');
    res.json({customer:row});
  });
  r.use((err,_req,res,next)=>{if(!err.farmError)return next(err);res.status(err.status).json({error:{code:err.publicCode || (err.status===409?'STOCK_CONFLICT':err.status===403?'FORBIDDEN':err.status===404?'NOT_FOUND':'INVALID_REQUEST'),message:err.message}});});
  return r;
}
