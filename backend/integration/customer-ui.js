// Browser fixture authentication and disposable PostgreSQL only. Never loads .env.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import express from 'express';
import {createFinalApp} from '../src/final-api.js';
const require=createRequire(import.meta.url);
const {PGlite}=require(process.env.EGGTRACK_PGLITE_MODULE || '../../.tmp/pg-qa/node_modules/@electric-sql/pglite');
const {chromium}=require('../../.tmp/browser-qa/node_modules/playwright');
const pg=new PGlite();
let server,browser;
const user='00000000-0000-4000-8000-000000000001';
const enc=x=>Buffer.from(JSON.stringify(x)).toString('base64url');
const token=enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:user,exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})+'.'+enc('fixture');
const reports=[];
try {
  await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
  await pg.exec(readFileSync(new URL('../../supabase/initial_schema_reviewed.sql',import.meta.url),'utf8'));
  await pg.exec(`CREATE TABLE employee_auth_link(auth_user_id uuid,employee_id char(8));
    INSERT INTO employee(employee_id,fname,lname,position,status) VALUES('EMP-0001','QA','Fixture','Farm Manager','Active');
    INSERT INTO employee_auth_link VALUES('${user}','EMP-0001');
    INSERT INTO customer VALUES('CUS-0001','Juan Fixture','09000000000'),('CUS-0002','Other Fixture',NULL);`);
  const app=createFinalApp({query:(s,v)=>pg.query(s,v),write:fn=>pg.transaction(fn)},{getUser:async value=>value===token?{data:{user:{id:user}}}:{error:{status:401}}});
  app.use(express.static(new URL('../../frontend/dist',import.meta.url).pathname.replace(/^\/(\w:)/,'$1')));
  server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  browser=await chromium.launch({channel:'msedge',headless:true});
  const context=await browser.newContext();
  const page=await context.newPage();
  const errors=[];
  page.on('pageerror',error=>errors.push(error.message));
  await page.route('**/*',async route=>{
    const url=new URL(route.request().url());
    if(url.origin===base)return route.continue();
    if(url.protocol==='https:'&&url.pathname==='/auth/v1/token')return route.fulfill({json:{
      access_token:token,token_type:'bearer',expires_in:3600,refresh_token:'fixture-refresh',
      user:{id:user,aud:'authenticated',email:'qa@example.invalid',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:new Date().toISOString()}
    }});
    if(url.pathname==='/auth/v1/logout')return route.fulfill({json:{}});
    return route.abort();
  });
  const open=async hash=>{
    await page.evaluate(hash=>{location.hash=hash},'#'+hash);
    await page.locator('h1').filter({hasText:new RegExp('^'+({customers:'Customers',sales:'Sales',production:'Egg production',inventory:'Inventory',expenses:'Expenses',dashboard:'Dashboard'}[hash])+'$')}).waitFor();
  };
  await page.goto(base);
  await page.locator('#login-email').fill('qa@example.invalid');
  await page.locator('#login-password').fill('fixture-password');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();
  await open('customers');
  await page.getByRole('cell',{name:'Juan Fixture',exact:true}).waitFor();
  reports.push('Manager navigation, list and fixture sign-in passed');
  await page.locator('#customer-query').fill('nobody');
  await page.locator('#customer-search').evaluate(form=>form.requestSubmit());
  await page.getByText('No customers match this search.',{exact:true}).waitFor();
  await page.locator('#customer-query').fill('CUS-0001');
  await page.locator('#customer-search').evaluate(form=>form.requestSubmit());
  await page.getByRole('cell',{name:'Juan Fixture',exact:true}).waitFor();
  await page.getByRole('button',{name:/View \/ edit Juan/}).click();
  await page.locator('#customer-edit-contact').waitFor();
  assert.equal(await page.locator('#customer-edit-contact').inputValue(),'09000000000');
  await page.locator('#customer-edit-name').fill('Juan Corrected');
  const correction=page.waitForRequest(r=>r.method()==='PATCH'&&r.url().includes('/customers/'));
  await page.getByRole('button',{name:'Save corrections'}).click();
  assert.deepEqual((await correction).postDataJSON(),{customer_name:'Juan Corrected'});
  await page.getByText('Customer corrections saved.',{exact:true}).waitFor();
  assert.equal((await pg.query("SELECT contact_no FROM customer WHERE customer_id='CUS-0001'")).rows[0].contact_no,'09000000000');
  reports.push('Server search, empty result, detail and partial PATCH passed');
  // Backend rejection and duplicate-submit protection with a delayed real request.
  await page.locator('#customer-create-name').fill('New Fixture');
  await page.locator('#customer-create-contact').fill('123');
  await page.locator('#customer-create').evaluate(form=>form.requestSubmit());
  await page.getByText('Enter 11 digits beginning with 09, or leave blank.',{exact:true}).waitFor();
  await page.locator('#customer-create-contact').fill('');
  let creates=0;
  await page.route('**/api/customers',async route=>{
    if(route.request().method()==='POST'){creates++;await new Promise(r=>setTimeout(r,150));}
    return route.continue();
  });
  await page.locator('#customer-create').evaluate(form=>{form.requestSubmit();form.requestSubmit();});
  await page.getByText('Customer saved: CUS-0000.',{exact:true}).waitFor();
  assert.equal(creates,1);
  await page.getByRole('cell',{name:'New Fixture',exact:true}).waitFor();
  await page.unroute('**/api/customers');
  reports.push('Input validation, creation, assigned ID, refresh and duplicate-submit prevention passed');
  // Errors and retry use mocked failures, successful retries reach Express.
  await page.route('**/api/customers?search=retry',route=>route.fulfill({status:503,json:{error:{code:'SERVICE_UNAVAILABLE',message:'private'}}}),{times:1});
  await page.locator('#customer-query').fill('retry');
  await page.locator('#customer-search').evaluate(form=>form.requestSubmit());
  await page.getByRole('button',{name:'Try again',exact:true}).waitFor();
  await page.getByRole('button',{name:'Try again',exact:true}).click();
  await page.getByText('No customers match this search.',{exact:true}).waitFor();
  await page.route('**/api/customers',route=>route.request().method()==='POST'?route.fulfill({status:400,json:{error:{code:'INVALID_REQUEST',message:'Check the customer name.'}}}):route.continue(),{times:1});
  await page.locator('#customer-create-name').fill('Rejected Fixture');
  await page.locator('#customer-create').evaluate(form=>form.requestSubmit());
  await page.getByText('Check the customer name.',{exact:true}).waitFor();
  await page.unroute('**/api/customers');
  // Late search response must not overwrite a newer search.
  await page.route('**/api/customers?search=slow',async route=>{await new Promise(r=>setTimeout(r,300));await route.fulfill({json:{customers:[{customer_id:'CUS-9999',customer_name:'Stale response'}]}});});
  await page.locator('#customer-query').fill('slow');await page.locator('#customer-search').evaluate(form=>form.requestSubmit());
  await page.locator('#customer-query').fill('Juan');await page.locator('#customer-search').evaluate(form=>form.requestSubmit());
  await page.getByRole('cell',{name:'Juan Corrected',exact:true}).waitFor();
  await page.waitForTimeout(400);
  assert.equal(await page.getByRole('cell',{name:'Stale response',exact:true}).count(),0);
  reports.push('Backend validation, failed-read retry and stale search suppression passed');
  await open('production');
  await page.locator('#production-SZ01').fill('95');
  await page.getByRole('button',{name:'Save production record'}).click();
  await page.getByText('1 production record',{exact:true}).waitFor();
  await open('sales');
  await page.locator('#sale-customer-search').fill('New Fixture');
  await page.getByRole('button',{name:'Find customers',exact:true}).click();
  await page.locator('#sale-customer-results').selectOption('CUS-0000');
  await page.locator('#sale-trays').fill('2');
  assert.equal(await page.locator('#sale-total').textContent(),'₱360.00');
  await page.getByRole('button',{name:'Save sale',exact:true}).click();
  await page.getByText('1 sale',{exact:true}).waitFor();
  const sale=(await pg.query('SELECT * FROM sale')).rows[0];
  assert.equal(sale.customer_id,'CUS-0000');assert.equal(sale.sale_type,'Walk-in');assert.equal(sale.total_amount,'360.00');
  assert.equal((await pg.query("SELECT available_stock FROM inventory WHERE size_id='SZ01'")).rows[0].available_stock,35);
  // Required selection for completed online sales.
  await page.locator('#sale-type').selectOption('Online');
  await page.getByRole('button',{name:'Save sale',exact:true}).click();
  await page.getByText('Select a customer for a completed online sale.',{exact:true}).waitFor();
  await page.locator('#sale-customer-search').fill('Other Fixture');
  await page.getByRole('button',{name:'Find customers',exact:true}).click();
  await page.locator('#sale-customer-results').selectOption('CUS-0002');
  await pg.query("DELETE FROM customer WHERE customer_id='CUS-0002'");
  await page.getByRole('button',{name:'Save sale',exact:true}).click();
  await page.getByText('This customer is no longer available. Search and select another customer.',{exact:true}).waitFor();
  assert.equal(Number((await pg.query('SELECT count(*) FROM sale')).rows[0].count),1);
  await page.locator('#sale-customer-search').fill('Juan');
  await page.getByRole('button',{name:'Find customers',exact:true}).click();
  await page.locator('#sale-customer-results').selectOption('CUS-0001');
  await page.getByRole('button',{name:'Save sale',exact:true}).click();
  await page.getByText('2 sales',{exact:true}).waitFor();
  assert.equal(Number((await pg.query("SELECT count(*) FROM sale WHERE sale_type='Online' AND customer_id='CUS-0001'")).rows[0].count),1);
  await open('production');
  await page.locator('#production-SZ01').fill('30');
  await page.getByRole('button',{name:'Save production record'}).click();
  await page.getByText('2 production records',{exact:true}).waitFor();
  await open('sales');
  await page.getByRole('button',{name:'Save sale',exact:true}).click();
  await page.getByText('3 sales',{exact:true}).waitFor();
  assert.equal(Number((await pg.query("SELECT count(*) FROM sale WHERE sale_type='Walk-in' AND customer_id IS NULL")).rows[0].count),1);
  reports.push('Built frontend to Express/PostgreSQL: production, walk-in customer sale, tray pricing, stock deduction, missing/stale selection and completed online sale passed');
  await open('customers');
  await page.getByRole('cell',{name:'Juan Corrected',exact:true}).waitFor();
  for(const [width,height]of [[1366,768],[768,1024],[390,844]]){
    await page.setViewportSize({width,height});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.screenshot({path:join(tmpdir(),'eggtrack-customers-'+width+'.png'),fullPage:true});
  }
  reports.push('Customers page fits desktop, tablet and mobile widths');
  await page.setViewportSize({width:1366,height:768});
  await open('sales');
  await page.getByRole('button',{name:'Save sale',exact:true}).waitFor();
  for(const [width,height]of [[1366,768],[768,1024],[390,844]]){
    await page.setViewportSize({width,height});
    assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
    await page.screenshot({path:join(tmpdir(),'eggtrack-sales-'+width+'.png'),fullPage:true});
  }
  await page.setViewportSize({width:1366,height:768});
  await open('expenses');
  await page.locator('#expense-description').fill('Browser regression expense');
  await page.locator('#expense-amount').fill('10.25');
  await page.getByRole('button',{name:'Save expense',exact:true}).click();
  await page.getByRole('cell',{name:'Browser regression expense',exact:true}).waitFor();
  await page.getByRole('button',{name:/Edit description/}).click();
  await page.locator('#edit-description').fill('Corrected browser expense');
  await page.locator('#edit-description').press('Enter');
  await page.getByRole('cell',{name:'Corrected browser expense',exact:true}).waitFor();
  await page.reload();
  await page.getByRole('cell',{name:'Corrected browser expense',exact:true}).waitFor();
  await open('inventory');
  await page.getByRole('cell',{name:'Small',exact:true}).waitFor();
  await open('dashboard');
  await page.locator('.financial-summary').getByText('₱720.00',{exact:true}).waitFor();
  await open('customers');
  await page.getByRole('cell',{name:'Juan Corrected',exact:true}).waitFor();
  reports.push('Sales fits three widths; expense creation/correction/reload, inventory and dashboard regression checks passed');
  for(const role of ['Accountant','Sales Staff','Farm Worker','Inventory Staff']){
    await pg.query("UPDATE employee SET position=$1 WHERE employee_id='EMP-0001'",[role]);
    await page.reload();
    if(['Accountant','Sales Staff'].includes(role)){
      await page.getByRole('heading',{name:'Customers',exact:true,level:1}).waitFor();
      await page.getByRole('cell',{name:'Juan Corrected',exact:true}).waitFor();
      assert.equal(await page.locator('nav a[href="#customers"]').count(),1);
      assert.equal(await page.locator('#customer-create').count(),role==='Accountant'?0:1);
      assert.equal(await page.locator('[data-customer-id]').count()>0,role==='Sales Staff');
    }else{
      await page.getByText("Your account doesn't have permission to view customers.",{exact:true}).waitFor();
      assert.equal(await page.locator('nav a[href="#customers"]').count(),0);
      assert.equal(await page.locator('#customer-create').count(),0);
    }
  }
  reports.push('Accountant list-only, Sales Staff controls, denied-role navigation passed');
  await pg.query("UPDATE employee SET position='Farm Manager' WHERE employee_id='EMP-0001'");
  await page.reload();
  await page.getByRole('cell',{name:'Juan Corrected',exact:true}).waitFor();
  await page.route('**/api/customers?search=expired',route=>route.fulfill({status:401,json:{error:{code:'UNAUTHORIZED',message:'expired'}}}));
  await page.locator('#customer-query').fill('expired');await page.locator('#customer-search').evaluate(form=>form.requestSubmit());
  await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
  assert.equal(await page.locator('#customers-page').count(),0);
  assert.deepEqual(errors,[]);
  reports.push('Expired session clears customer UI and returns to login; zero browser runtime errors');
  await page.unroute('**/api/customers?search=expired');
  await page.locator('#login-email').fill('qa@example.invalid');
  await page.locator('#login-password').fill('fixture-password');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.getByRole('heading',{name:'Dashboard',exact:true}).waitFor();
  await page.getByRole('button',{name:'Sign out',exact:true}).click();
  await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
  assert.equal(await page.locator('nav').count(),0);
  reports.push('Explicit sign-out clears protected navigation and returns to login');
  console.log(reports.join('\n'));
}finally{
  await browser?.close();
  if(server)await new Promise(r=>server.close(r));
  await pg.close();
}

