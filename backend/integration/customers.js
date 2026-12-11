import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {createFinalApp} from '../src/final-api.js';

// Reuse the already installed, isolated QA engine. This script never loads .env.
const require=createRequire(import.meta.url);
const {PGlite}=require(process.env.EGGTRACK_PGLITE_MODULE || '../../.tmp/pg-qa/node_modules/@electric-sql/pglite');

test('customer HTTP integration against disposable PostgreSQL',async t=>{
  const pg=new PGlite();
  let server,role='Farm Manager',active=true,linked=true,failRead=false,conflictOnce=false;
  const headers={authorization:'Bearer isolated-customer-fixture-token','content-type':'application/json'};
  try{
    await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
    await pg.exec(readFileSync(new URL('../../supabase/initial_schema_reviewed.sql',import.meta.url),'utf8'));
    await pg.exec(`CREATE TABLE employee_auth_link(auth_user_id text,employee_id char(8));
      INSERT INTO employee(employee_id,fname,lname,position,status) VALUES('EMP-0001','Test','Employee','Farm Manager','Active');
      INSERT INTO employee_auth_link VALUES('fixture','EMP-0001');
      INSERT INTO customer VALUES('CUS-0001','Juan Test',NULL),('CUS-0002','Percent %_ Test',NULL);
      INSERT INTO sale VALUES('SAL-000001','2026-12-01','Walk-in','CUS-0001','EMP-0001',6.00);
      INSERT INTO sale_detail VALUES('SAL-000001','SZ01',1,6.00,6.00);
      INSERT INTO inventory VALUES('INV-000001','2026-12-01','SZ01',10,0,1,9,'EMP-0001');`);
    const snapshot=async()=>JSON.stringify(await Promise.all(['sale','sale_detail','inventory'].map(table=>pg.query('SELECT * FROM '+table))));
    const before=await snapshot();
    const db={
      async query(sql,values){
        if(sql.includes('employee_auth_link')){
          const result=await pg.query(sql,values);
          return {rows:linked?result.rows.map(row=>({...row,position:role,status:active?'Active':'Inactive'})):[]};
        }
        if(failRead)throw new Error('secret-database-information');
        return pg.query(sql,values);
      },
      write:work=>pg.transaction(client=>work({query:async(sql,values)=>{
        if(conflictOnce && sql.includes('INSERT INTO public.customer')){conflictOnce=false;return {rows:[]};}
        return client.query(sql,values);
      }})),
    };
    server=createFinalApp(db,{getUser:async token=>token===headers.authorization.slice(7)?{data:{user:{id:'fixture'}}}:{error:{status:401}}}).listen(0,'127.0.0.1');
    await new Promise(resolve=>server.once('listening',resolve));
    const base='http://127.0.0.1:'+server.address().port+'/api';
    async function call(path,status=200,method='GET',body,auth=headers){
      const res=await fetch(base+path,{method,headers:auth,body:body===undefined?undefined:JSON.stringify(body)});
      const data=await res.json();
      assert.equal(res.status,status,JSON.stringify(data));
      return {res,data};
    }
    await t.test('list compatibility and search by name, ID and literal wildcards',async()=>{
      const {data}=await call('/customers');
      assert.deepEqual(Object.keys(data),['customers']);
      assert.deepEqual(data.customers.map(c=>Object.keys(c)),[['customer_id','customer_name'],['customer_id','customer_name']]);
      for(const [search,expected]of [['juan',['CUS-0001']],['CUS-0002',['CUS-0002']],['%_',['CUS-0002']],["' OR 1=1",[]],['absent',[]]]){
        assert.deepEqual((await call('/customers?search='+encodeURIComponent(search))).data.customers.map(c=>c.customer_id),expected);
      }
    });
    await t.test('detail and missing or malformed IDs',async()=>{
      assert.equal((await call('/customers/CUS-0001')).data.customer.contact_no,null);
      await call('/customers/CUS-9999',404);
      await call('/customers/invalid',400);
      await call('/customers/CUS-9999',404,'PATCH',{customer_name:'Missing'});
    });
    let created;
    await t.test('manager creates a customer and duplicate IDs remain protected',async()=>{
      const {res,data}=await call('/customers',201,'POST',{customer_name:'  Customer Test  ',contact_no:'09000000000'});
      created=data.customer.customer_id;
      assert.equal(created,'CUS-0000');
      assert.equal(data.customer.customer_name,'Customer Test');
      assert.equal(res.headers.get('location'),'/api/customers/'+created);
      await assert.rejects(pg.query("INSERT INTO customer VALUES($1,'Duplicate',NULL)",[created]),{code:'23505'});
      await call('/customers',400,'POST',{customer_id:'CUS-0001',customer_name:'Overwrite'});
    });
    await t.test('partial corrections preserve omitted fields and can clear contact',async()=>{
      await call('/customers/'+created,200,'PATCH',{customer_name:'Corrected'});
      assert.equal((await call('/customers/'+created)).data.customer.contact_no,'09000000000');
      const {data}=await call('/customers/'+created,200,'PATCH',{contact_no:null});
      assert.equal(data.customer.customer_name,'Corrected');
      assert.equal(data.customer.contact_no,null);
      await call('/customers/CUS-0001',200,'PATCH',{customer_name:'Juan Corrected'});
    });
    await t.test('required fields and malformed payloads are rejected',async()=>{
      for(const body of [{},{contact_no:null},{customer_name:''},{customer_name:'x'.repeat(51)},{customer_name:'Bad\u0000name'},{customer_name:'Test',contact_no:9000000000},{customer_name:'Test',contact_no:''},{customer_name:'Test',contact_no:'123'},{customer_name:'Test',role:'Farm Manager'},[],null]){
        await call('/customers',400,'POST',body);
      }
      for(const body of [{},{customer_name:null},{contact_no:'09abc'},{customer_id:'CUS-1234'}])
        await call('/customers/'+created,400,'PATCH',body);
      for(const search of ['','x'.repeat(51),'%00','Juan&search=Test'])
        await call('/customers?search='+search,400);
      const response=await fetch(base+'/customers',{method:'POST',headers,body:'{'});
      assert.equal(response.status,400);
    });
    await t.test('unauthenticated, invalid, inactive and unlinked identities are denied',async()=>{
      await call('/customers',401,'GET',undefined,{});
      await call('/customers',401,'POST',{}, {'content-type':'application/json'});
      await call('/customers/'+created,401,'PATCH',{}, {'content-type':'application/json'});
      await call('/customers',401,'GET',undefined,{authorization:'Bearer invalid-fixture-session-token'});
      active=false;await call('/customers',403);active=true;
      linked=false;await call('/customers',403);linked=true;
    });
    await t.test('role matrix protects contact data and writes',async()=>{
      for(const denied of ['Farm Worker','Inventory Staff','Accountant']){
        role=denied;
        await call('/customers',denied==='Accountant'?200:403);
        await call('/customers/'+created,403);
        await call('/customers',403,'POST',{customer_name:'Denied'});
        await call('/customers/'+created,403,'PATCH',{customer_name:'Denied'});
      }
      role='Sales Staff';
      await call('/customers');
      await call('/customers?search=Juan');
      await call('/customers/'+created);
      const {data}=await call('/customers',201,'POST',{customer_name:'Sales-created fixture'});
      await call('/customers/'+data.customer.customer_id,200,'PATCH',{customer_name:'Sales-corrected fixture'});
      role='Farm Manager';
    });
    await t.test('allocation retries a conflicting insert and concurrent requests get unique IDs',async()=>{
      conflictOnce=true;
      await call('/customers',201,'POST',{customer_name:'Retry fixture'});
      assert.equal(conflictOnce,false);
      const results=await Promise.all(Array.from({length:8},(_,i)=>call('/customers',201,'POST',{customer_name:'Concurrent '+i})));
      const ids=results.map(r=>r.data.customer.customer_id);
      assert.equal(new Set(ids).size,8);
      assert.ok(ids.every(id=>/^CUS-\d{4}$/.test(id)));
    });
    await t.test('database failures are sanitized',async()=>{
      failRead=true;
      const {data}=await call('/customers',503);
      assert.equal(data.error.code,'SERVICE_UNAVAILABLE');
      assert.doesNotMatch(JSON.stringify(data),/secret-database-information/);
      failRead=false;
    });
    await t.test('customer changes preserve sales references, lines and inventory',async()=>{
      assert.equal(await snapshot(),before);
      assert.equal((await pg.query("SELECT customer_id FROM sale WHERE sale_no='SAL-000001'")).rows[0].customer_id,'CUS-0001');
    });
    await t.test('production, sales, inventory and expense workflows retain their behavior',async()=>{
      const date=new Intl.DateTimeFormat('en-CA',{timeZone:'Asia/Manila',year:'numeric',month:'2-digit',day:'2-digit'}).format(new Date());
      const production=(await call('/eggs',201,'POST',{production_date:date,lines:[{size_id:'SZ02',quantity:60}]})).data.egg;
      await call('/eggs/'+production.production_id);
      const sale=(await call('/sales',201,'POST',{sale_date:date,sale_type:'Walk-in',customer_id:created,lines:[{size_id:'SZ02',quantity:30}]})).data.sale;
      assert.equal(sale.total_amount,'210.00');
      assert.equal((await call('/sales/'+sale.sale_no)).data.sale.customer_id,created);
      const stock=(await call('/inventory')).data.inventory.find(row=>row.size_id==='SZ02');
      assert.equal(stock.available_stock,30);
      const beforeFailure=await snapshot();
      await call('/sales',409,'POST',{sale_date:date,sale_type:'Walk-in',lines:[{size_id:'SZ02',quantity:31}]});
      assert.equal(await snapshot(),beforeFailure);
      const cancel=await fetch(base+'/sales/'+sale.sale_no,{method:'DELETE',headers});
      assert.equal(cancel.status,204);
      const remove=await fetch(base+'/eggs/'+production.production_id,{method:'DELETE',headers});
      assert.equal(remove.status,204);
      const expense=(await call('/expenses',201,'POST',{expense_date:date,category_id:'CT02',expense_desc:'Isolated expense',amount:'1.25'})).data.expense;
      await call('/expenses/'+expense.expense_id,200,'PATCH',{expense_desc:'Corrected expense'});
      assert.equal((await call('/expenses/'+expense.expense_id)).data.expense.expense_desc,'Corrected expense');
      const filtered=await call('/expenses?from='+date+'&to='+date+'&category_id=CT02');
      assert.equal(filtered.data.expenses.length,1);
      assert.equal((await fetch(base+'/expenses/'+expense.expense_id,{method:'DELETE',headers})).status,204);
    });
    await t.test('full identifier space returns controlled conflict without overwriting',async()=>{
      await pg.exec("INSERT INTO customer SELECT 'CUS-'||lpad(n::text,4,'0'),'Capacity fixture',NULL FROM generate_series(0,9999) n ON CONFLICT DO NOTHING");
      const {data}=await call('/customers',409,'POST',{customer_name:'Capacity exceeded'});
      assert.equal(data.error.code,'CUSTOMER_ID_UNAVAILABLE');
      assert.equal(Number((await pg.query('SELECT count(*) FROM customer')).rows[0].count),10000);
    });
  }finally{
    if(server)await new Promise(resolve=>server.close(resolve));
    await pg.close();
  }
});

