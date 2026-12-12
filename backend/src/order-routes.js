import { randomInt } from 'node:crypto';
import express from 'express';
const bad = (status,message) => Object.assign(new Error(message),{orderError:true,status});
const roles = ['Farm Manager','Sales Staff'];
const today = () => new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
const ref = prefix => prefix + '-' + String(randomInt(1000000)).padStart(6,'0');
export function staffOrderRouter(db) {
  const r=express.Router();
  r.use((req,res,next)=>roles.includes(req.employee.position)?next():res.status(403).json({error:{code:'FORBIDDEN',message:'Only Farm Managers and Sales Staff can manage customer orders.'}}));
  r.use(express.json({limit:'8kb'}));
  r.get('/',async(_req,res)=>{
    const {rows}=await db.query(`SELECT o.order_id,o.created_at::date::text AS created_at,o.status,o.notes,o.total_amount::text,c.customer_name,c.contact_no,
      json_agg(json_build_object('size_id',d.size_id,'size_name',s.size_name,'trays',d.trays,'quantity_eggs',d.quantity_eggs,'line_total',d.line_total::text) ORDER BY d.size_id) AS items
      FROM public.customer_order o JOIN public.customer c USING(customer_id) JOIN public.customer_order_detail d USING(order_id) JOIN public.egg_size s USING(size_id)
      GROUP BY o.order_id,c.customer_name,c.contact_no ORDER BY o.created_at DESC LIMIT 300`);
    res.json({orders:rows});
  });
  r.patch('/:orderId/status',async(req,res)=>{
    const status=req.body?.status;
    if(!['Confirmed','Rejected','Completed'].includes(status)) throw bad(400,'Choose Confirmed, Rejected, or Completed.');
    const result=await db.write(async client=>{
      await client.query('SELECT pg_advisory_xact_lock(140014)');
      const order=(await client.query('SELECT * FROM public.customer_order WHERE order_id=$1 FOR UPDATE',[req.params.orderId])).rows[0];
      if(!order)throw bad(404,'Order not found.');
      const allowed={Pending:['Confirmed','Rejected'],Confirmed:['Completed']}[order.status]||[];
      if(!allowed.includes(status))throw bad(409,`An order with status ${order.status} cannot be changed to ${status}.`);
      let saleNo=null;
      if(status==='Completed'){
        const lines=(await client.query('SELECT size_id,quantity_eggs,unit_price,line_total FROM public.customer_order_detail WHERE order_id=$1 ORDER BY size_id',[order.order_id])).rows;
        const stockDate=today();
        const snapshots=[];
        for(const line of lines){
          const latest=(await client.query('SELECT inventory_id,inventory_date::text,available_stock FROM public.inventory WHERE size_id=$1 ORDER BY inventory_date DESC LIMIT 1 FOR UPDATE',[line.size_id])).rows[0];
          if(!latest || latest.inventory_date>stockDate || Number(latest.available_stock)<Number(line.quantity_eggs))throw bad(409,'Current stock is insufficient. Refresh inventory before completing this order.');
          snapshots.push({line,latest});
        }
        saleNo=ref('SAL');
        const total=Number(order.total_amount);
        await client.query(`INSERT INTO public.sale(sale_no,sale_date,sale_type,customer_id,employee_id,total_amount) VALUES($1,$2,'Online',$3,$4,$5)`,[saleNo,stockDate,order.customer_id,req.employee.employee_id,total.toFixed(2)]);
        for(const {line,latest} of snapshots){
          if(latest.inventory_date===stockDate){
            await client.query('UPDATE public.inventory SET quantity_sold=quantity_sold+$2,available_stock=available_stock-$2,employee_id=$3 WHERE inventory_id=$1',[latest.inventory_id,line.quantity_eggs,req.employee.employee_id]);
          }else{
            const starting=Number(latest.available_stock),sold=Number(line.quantity_eggs);
            await client.query('INSERT INTO public.inventory(inventory_id,inventory_date,size_id,starting_stock,quantity_produced,quantity_sold,available_stock,employee_id) VALUES($1,$2,$3,$4,0,$5,$6,$7)',[ref('INV'),stockDate,line.size_id,starting,sold,starting-sold,req.employee.employee_id]);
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
  r.use((err,_req,res,next)=>err.orderError?res.status(err.status).json({error:{code:'ORDER_REQUEST_FAILED',message:err.message}}):next(err));
  return r;
}
