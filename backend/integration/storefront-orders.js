import test from 'node:test';
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import express from 'express';
import {createFinalApp} from '../src/final-api.js';

const require=createRequire(import.meta.url);
const {PGlite}=require('../../.tmp/pg-qa/node_modules/@electric-sql/pglite');
const {chromium}=require('../../.tmp/browser-qa/node_modules/playwright');
const sql=path=>readFileSync(new URL('../../supabase/'+path,import.meta.url),'utf8');
function fixture(index){
  const id='00000000-0000-4000-8000-'+String(index).padStart(12,'0');
  const user={id,email:'user'+index+'@example.invalid',aud:'authenticated',role:'authenticated',
    email_confirmed_at:new Date().toISOString(),app_metadata:{},user_metadata:{},created_at:new Date().toISOString()};
  const encode=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
  const token=[encode({alg:'HS256',typ:'JWT'}),encode({sub:id,exp:Math.floor(Date.now()/1000)+3600}),encode('fixture')].join('.');
  return {user,token};
}

test('customer storefront and staff fulfillment share the PostgreSQL order lifecycle',async t=>{
  const pg=new PGlite();
  const [buyer,staff,other]=[1,2,3].map(fixture);
  let server,browser,base,orderId;
  try{
    await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated; CREATE SCHEMA auth; CREATE TABLE auth.users(id uuid PRIMARY KEY);');
    await pg.exec(sql('initial_schema_reviewed.sql'));
    await pg.exec(sql('proposals/employee_auth_link.sql'));
    await pg.exec(sql('proposals/customer_orders_preflight.sql'));
    await pg.exec(sql('migrations/202612110001_customer_portal_orders.sql'));
    await pg.exec(sql('proposals/customer_orders_preflight.sql'));
    for(const identity of [buyer,staff,other])await pg.query('INSERT INTO auth.users VALUES ($1)',[identity.user.id]);
    await pg.exec("INSERT INTO employee(employee_id,fname,lname,position,status) VALUES('EMP-0001','Sales','Fixture','Sales Staff','Active')");
    await pg.query("INSERT INTO employee_auth_link(auth_user_id,employee_id) VALUES($1,'EMP-0001')",[staff.user.id]);
    await pg.exec("INSERT INTO inventory VALUES('INV-000001','2025-01-01','SZ01',0,60,0,60,'EMP-0001'),('INV-000002','2025-01-01','SZ02',0,30,0,30,'EMP-0001')");
    const app=createFinalApp({query:(s,v)=>pg.query(s,v),write:fn=>pg.transaction(fn)},{
      getUser:async token=>({data:{user:[buyer,staff,other].find(f=>f.token===token)?.user}})
    });
    const dist=fileURLToPath(new URL('../../frontend/dist/',import.meta.url));
    app.use(express.static(dist));app.get('/customer-portal',(_req,res)=>res.sendFile('index.html',{root:dist}));
    server=app.listen(0,'127.0.0.1');await new Promise(resolve=>server.once('listening',resolve));
    base='http://127.0.0.1:'+server.address().port;
    const api=async(identity,path,method='GET',body)=>fetch(base+'/api'+path,{method,headers:{'content-type':'application/json',authorization:'Bearer '+identity.token},body:body&&JSON.stringify(body)});
    const items=[{size_id:'SZ01',trays:1}];
    const profile={customer_name:'Online Fixture',contact_no:'09000000000'};
    await t.test('confirmed identity and separate staff/customer accounts are required',async()=>{
      other.user.email_confirmed_at=null;
      assert.equal((await api(other,'/customer/register','POST',profile)).status,403);
      assert.equal((await api(staff,'/customer/register','POST',profile)).status,403);
      assert.equal((await api(buyer,'/customer/register','POST',{...profile,customer_id:'CUS-0001'})).status,400);
      assert.equal((await api(buyer,'/staff/orders')).status,403);
      assert.equal((await pg.query('SELECT count(*) FROM customer_auth_link')).rows[0].count,0);
    });
    browser=await chromium.launch({channel:'msedge',headless:true});
    const errors=[];
    async function newPage(identity){
      const page=await browser.newPage();page.setDefaultTimeout(8000);
      page.on('pageerror',err=>errors.push(err.message));
      // All provider traffic terminates in this browser fixture.
      await page.route('**/*',route=>{
        const url=new URL(route.request().url());
        if(url.origin===base)return route.continue();
        if(url.pathname==='/auth/v1/signup'){
          assert.equal(url.searchParams.get('redirect_to'),base+'/customer.html');
          return route.fulfill({json:{...identity.user,email_confirmed_at:null}});
        }
        if(url.pathname==='/auth/v1/user')return route.fulfill({json:identity.user});
        if(url.pathname==='/auth/v1/token')return route.fulfill({json:{access_token:identity.token,token_type:'bearer',expires_in:3600,refresh_token:'fixture-refresh',user:identity.user}});
        if(url.pathname==='/auth/v1/logout')return route.fulfill({json:{}});
        return route.abort();
      });
      return page;
    }
    const customerPage=await newPage(buyer);
    await t.test('signup callback, profile creation, cart, notes and order submission',async()=>{
      await customerPage.goto(base+'/customer.html');
      await customerPage.getByRole('button',{name:'Create an account'}).click();
      await customerPage.locator('#customer-email').fill(buyer.user.email);
      await customerPage.locator('#customer-password').fill('fixture-password');
      await customerPage.getByRole('button',{name:'Create account',exact:true}).click();
      await customerPage.getByText(/Check your email for confirmation/).waitFor();
      await customerPage.goto('about:blank');
      await customerPage.goto(base+'/customer.html#type=signup&access_token='+buyer.token+'&refresh_token=fixture-refresh');
      await customerPage.getByRole('heading',{name:'Finish your customer profile'}).waitFor();
      assert.ok(!customerPage.url().includes('#'));
      await customerPage.locator('#customer-name').fill(profile.customer_name);
      await customerPage.locator('#customer-phone').fill(profile.contact_no);
      await customerPage.getByRole('button',{name:'Save profile'}).click();
      await customerPage.locator('#qty-SZ01').fill('1');
      await customerPage.locator('#order-notes').fill('Morning pickup');
      await customerPage.getByRole('button',{name:'Place order'}).click();
      await customerPage.locator('.customer-order').getByText('Pending').waitFor();
      const placed=(await (await api(buyer,'/customer/orders')).json()).orders[0];
      assert.equal(placed.total_amount,'180.00');assert.equal(placed.items[0].eggs,30);assert.equal(placed.notes,'Morning pickup');
      orderId=placed.order_id;
      assert.equal((await api(buyer,'/customer/orders','POST',{items,customer_id:'CUS-0000'})).status,400);
      assert.equal((await api(buyer,'/customer/orders','POST',{items:[{...items[0],unit_price:'0.01'}]})).status,400);
      assert.equal((await api(buyer,'/customer/orders','POST',{items:[{size_id:'SZ01',trays:99}]})).status,409);
    });
    await t.test('staff confirm and complete once, customer sees the completed purchase',async()=>{
      assert.equal((await api(staff,'/staff/orders/'+orderId+'/status','PATCH',{status:'Completed'})).status,409);
      const sales=await newPage(staff);
      await sales.goto(base);await sales.locator('#login-email').fill(staff.user.email);await sales.locator('#login-password').fill('fixture-password');
      await sales.getByRole('button',{name:'Sign in',exact:true}).click();
      await sales.getByRole('link',{name:'Customer Orders'}).click();
      await sales.getByText('Customer note: Morning pickup').waitFor();
      await sales.getByRole('button',{name:'Confirm',exact:true}).click();
      await sales.getByRole('button',{name:'Complete order'}).click();
      await sales.locator('.staff-order .status-pill').getByText('Completed',{exact:true}).waitFor();
      const details=(await (await api(staff,'/staff/orders/'+orderId)).json()).order;
      assert.equal(details.status,'Completed');
      assert.equal((await api(staff,'/staff/orders/'+orderId+'/status','PATCH',{status:'Completed'})).status,409);
      await customerPage.reload();await customerPage.locator('.customer-order').getByText('Completed').waitFor();
      await customerPage.getByRole('link',{name:'My account'}).click();
      await customerPage.getByRole('cell',{name:'₱180.00'}).waitFor();
      await customerPage.getByRole('button',{name:'Sign out'}).click();
      await customerPage.goto(base+'/customer.html');await customerPage.locator('#customer-email').fill(buyer.user.email);
      await customerPage.locator('#customer-password').fill('fixture-password');
      await customerPage.getByRole('button',{name:'Sign in',exact:true}).click();
      await customerPage.locator('.customer-order').getByText('Completed').waitFor();
      assert.equal((await pg.query('SELECT count(*) FROM sale')).rows[0].count,1);
      assert.deepEqual(errors,[]);
    });
    await t.test('ownership, rejection, insufficient stock rollback and concurrent completion',async()=>{
      other.user.email_confirmed_at=new Date().toISOString();
      assert.equal((await api(other,'/customer/register','POST',profile)).status,201);
      assert.deepEqual((await (await api(other,'/customer/orders')).json()).orders,[]);
      assert.deepEqual((await (await api(other,'/customer/me')).json()).purchases,[]);
      const place=async(lines)=>{const res=await api(buyer,'/customer/orders','POST',{items:lines});assert.equal(res.status,201);return (await res.json()).order.order_id;};
      const change=(id,status)=>api(staff,'/staff/orders/'+id+'/status','PATCH',{status});
      const rejected=await place(items);assert.equal((await change(rejected,'Rejected')).status,200);
      assert.equal((await change(rejected,'Confirmed')).status,409);
      const multi=await place([...items,{size_id:'SZ02',trays:1}]),last=await place([{size_id:'SZ02',trays:1}]);
      for(const id of [multi,last])assert.equal((await change(id,'Confirmed')).status,200);
      const attempts=await Promise.all([change(last,'Completed'),change(last,'Completed')]);
      assert.deepEqual(attempts.map(r=>r.status).sort(),[200,409]);
      assert.equal((await change(multi,'Completed')).status,409);
      assert.equal((await pg.query("SELECT available_stock FROM inventory WHERE size_id='SZ01' ORDER BY inventory_date DESC LIMIT 1")).rows[0].available_stock,30);
      assert.equal((await pg.query('SELECT count(*) FROM sale')).rows[0].count,2);
      assert.equal((await pg.query('SELECT status FROM customer_order WHERE order_id=$1',[multi])).rows[0].status,'Confirmed');
      await pg.exec("UPDATE employee SET position='Accountant'");
      assert.equal((await api(staff,'/staff/orders')).status,403);
      await pg.exec("UPDATE employee SET position='Farm Manager'");
      assert.equal((await api(staff,'/staff/orders')).status,200);
      await pg.exec("UPDATE employee SET status='Inactive'");
      assert.equal((await api(staff,'/staff/orders')).status,403);
    });
  }finally{await browser?.close();if(server)await new Promise(resolve=>server.close(resolve));await pg.close();}
});
