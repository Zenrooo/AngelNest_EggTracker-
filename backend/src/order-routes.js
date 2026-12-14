import { randomInt } from 'node:crypto';
import express from 'express';
import {locked, stock} from './farm-routes.js';
const bad = (status,message) => Object.assign(new Error(message),{orderError:true,status});
const roles = ['Farm Manager','Sales Staff'];
const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const ref = prefix => prefix + '-' + String(randomInt(1000000)).padStart(6,'0');
export function staffOrderRouter(db) {
  const r=express.Router();
  r.use((req,res,next)=>roles.includes(req.employee.position)?next():res.status(403).json({error:{code:'FORBIDDEN',message:'Only Farm Managers and Sales Staff can manage customer orders.'}}));
  r.use(express.json({limit:'8kb'}));
  r.param('orderId',(req,res,next,value)=>/^ORD-\d{6}$/.test(value)?next():next(bad(400,'Invalid order number.')));
  r.get(['/', '/:orderId'],async(req,res)=>{
    const filter=req.params.orderId?'WHERE o.order_id=$1':'';
    // sale_no: the sale recorded when the order was completed (null until then). Read-only.
    const {rows}=await db.query(`SELECT o.order_id,(o.created_at AT TIME ZONE 'Asia/Manila')::date::text AS created_at,o.status,o.notes,o.total_amount::text,o.sale_no,c.customer_name,c.contact_no,
      json_agg(json_build_object('size_id',d.size_id,'size_name',s.size_name,'trays',d.trays,'quantity_eggs',d.quantity_eggs,'line_total',d.line_total::text) ORDER BY d.size_id) AS items
      FROM public.customer_order o JOIN public.customer c USING(customer_id) JOIN public.customer_order_detail d USING(order_id) JOIN public.egg_size s USING(size_id)
      ${filter} GROUP BY o.order_id,c.customer_name,c.contact_no ORDER BY o.created_at DESC LIMIT 300`,req.params.orderId?[req.params.orderId]:[]);
    if(req.params.orderId){if(!rows.length)throw bad(404,'Order not found.');return res.json({order:rows[0]});}
    res.json({orders:rows});
  });
  r.patch('/:orderId/status',async(req,res)=>{
    const status=req.body?.status;
    if(!['Confirmed','Rejected','Completed'].includes(status)) throw bad(400,'Choose Confirmed, Rejected, or Completed.');
    const result=await locked(db,async client=>{
      const authorized=await client.query(`SELECT 1 FROM public.employee e JOIN public.employee_auth_link l USING(employee_id)
        WHERE l.auth_user_id=$1 AND e.employee_id=$2 AND e.status='Active' AND e.position=ANY($3) FOR SHARE OF e,l`,
        [req.authUser.id,req.employee.employee_id,roles]);
      if(!authorized.rows.length)throw bad(403,'Your account cannot manage orders.');
      const order=(await client.query('SELECT * FROM public.customer_order WHERE order_id=$1 FOR UPDATE',[req.params.orderId])).rows[0];
      if(!order)throw bad(404,'Order not found.');
      // Stock moves only on completion, so a confirmed order can still be rejected safely.
      const allowed={Pending:['Confirmed','Rejected'],Confirmed:['Completed','Rejected']}[order.status]||[];
      if(!allowed.includes(status))throw bad(409,`Order ${order.order_id} is already ${order.status} and cannot be changed to ${status}. Refresh the list.`);
      let saleNo=null;
      if(status==='Completed'){
        const lines=(await client.query('SELECT d.size_id,s.size_name,d.quantity_eggs,d.unit_price,d.line_total FROM public.customer_order_detail d JOIN public.egg_size s USING(size_id) WHERE d.order_id=$1 ORDER BY d.size_id',[order.order_id])).rows;
        const stockDate=today();
        if (!lines.length) throw bad(409,'This order has no items.');
        saleNo=ref('SAL');
        await client.query(`INSERT INTO public.sale(sale_no,sale_date,sale_type,customer_id,employee_id,total_amount)
          VALUES($1,$2,'Online',$3,$4,$5)`,[saleNo,stockDate,order.customer_id,req.employee.employee_id,order.total_amount]);
        for(const line of lines){
          try{await stock(client,line.size_id,stockDate,0,line.quantity_eggs,req.employee.employee_id);}
          catch(err){
            // The whole transaction rolls back; no sale or stock change is kept.
            if(err.farmError&&err.status===409&&err.message.startsWith('Insufficient'))
              throw bad(409,`Not enough ${line.size_name} eggs in stock to complete this order (needs ${line.quantity_eggs}). Record production first, or reject the order.`);
            throw err;
          }
          await client.query('INSERT INTO public.sale_detail(sale_no,size_id,quantity_sold,unit_price,line_total) VALUES($1,$2,$3,$4,$5)',[saleNo,line.size_id,line.quantity_eggs,line.unit_price,line.line_total]);
        }
      }
      const updated=(await client.query(`UPDATE public.customer_order SET status=$2,updated_at=now(),sale_no=COALESCE($3,sale_no) WHERE order_id=$1 RETURNING order_id,status,updated_at::text,sale_no`,[order.order_id,status,saleNo])).rows[0];
      await client.query('INSERT INTO public.customer_order_status_history(order_id,status,changed_by,changed_at) VALUES($1,$2,$3,now())',[order.order_id,status,req.employee.employee_id]);
      return updated;
    });
    res.json({order:result});
  });
  r.use((err,_req,res,next)=>(err.orderError || err.farmError)?res.status(err.status).json({error:{code:'ORDER_REQUEST_FAILED',message:err.message}}):next(err));
  return r;
}
