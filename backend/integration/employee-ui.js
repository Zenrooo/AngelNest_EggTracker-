// Built frontend -> actual Express -> disposable PostgreSQL. Auth responses are fixtures.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import express from 'express';
import {createFinalApp} from '../src/final-api.js';
const require=createRequire(import.meta.url);
const {PGlite}=require(process.env.EGGTRACK_PGLITE_MODULE || '../../.tmp/pg-qa/node_modules/@electric-sql/pglite');
const {chromium}=require('../../.tmp/browser-qa/node_modules/playwright');
const pg=new PGlite();
let server,browser;
const user='11111111-1111-4111-8111-111111111111';
const enc=value=>Buffer.from(JSON.stringify(value)).toString('base64url');
const token=enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:user,exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})+'.'+enc('fixture');
try{
 await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
 await pg.exec(readFileSync(new URL('../../supabase/initial_schema_reviewed.sql',import.meta.url),'utf8'));
 await pg.exec(`CREATE TABLE employee_auth_link(auth_user_id uuid PRIMARY KEY,employee_id char(8) UNIQUE REFERENCES employee);
   INSERT INTO employee(employee_id,fname,mname,lname,position,status) VALUES('EMP-0001','QA','Middle','Manager','Farm Manager','Active'),('EMP-0002','Other',NULL,'Worker','Farm Worker','Active');
   INSERT INTO employee_auth_link VALUES('${user}','EMP-0001');
   INSERT INTO customer VALUES('CUS-0000','Customer fixture',NULL);`);
 const app=createFinalApp({query:(s,v)=>pg.query(s,v),write:fn=>pg.transaction(fn)},{getUser:async value=>value===token?{data:{user:{id:user}}}:{error:{status:401}}});
 app.use(express.static(fileURLToPath(new URL('../../frontend/dist',import.meta.url))));
 server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));
 const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({channel:'msedge',headless:true});
 const page=await browser.newPage();
 page.setDefaultTimeout(10000);
 const errors=[];
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',route=>{
  const url=new URL(route.request().url());
  if(url.origin===base)return route.continue();
  if(url.pathname==='/auth/v1/token')return route.fulfill({json:{access_token:token,token_type:'bearer',expires_in:3600,refresh_token:'fixture-refresh',user:{id:user,aud:'authenticated',email:'qa@example.invalid',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:new Date().toISOString()}}});
  if(url.pathname==='/auth/v1/logout')return route.fulfill({json:{}});
  return route.abort();
 });
 async function login(){
  await page.locator('#login-email').fill('qa@example.invalid');await page.locator('#login-password').fill('fixture-password');
  await page.getByRole('button',{name:'Sign in',exact:true}).click();
  await page.getByRole('heading',{name:'Dashboard',exact:true,level:1}).waitFor();
 }
 async function openEmployees(){
  await page.evaluate(()=>{location.hash='#employees'});
  await page.getByRole('heading',{name:'Employees',exact:true,level:1}).waitFor();
 }
 await page.goto(base);await login();await openEmployees();
 await page.getByRole('cell',{name:'Other Worker',exact:true}).waitFor();
 assert.equal(await page.locator('nav a[href="#employees"]').count(),1);
 assert.equal(await page.getByRole('button',{name:'Copy token for Postman',exact:true}).count(),0);
 await page.getByText(/Account-link status is unavailable/).waitFor();
 await page.getByText(/The API returns up to 500 employees/).waitFor();
 await page.locator('#employee-query').fill('EMP-0002');await page.locator('#employee-query').press('Enter');
 assert.equal(await page.getByRole('cell',{name:'QA Manager',exact:true}).count(),0);
 await page.locator('#employee-query').fill('not present');await page.locator('#employee-query').press('Enter');
 await page.getByText('No employees match this filter.',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Clear',exact:true}).click();
 console.log('PASS: manager navigation, bounded loaded-record filtering, empty results and account-status clarity');
 await page.locator('#employee-create').evaluate(form=>form.requestSubmit());
 await page.locator('#employee-create-fname-error').getByText('Enter 1 to 20 characters without control characters.',{exact:true}).waitFor();
 await page.locator('#employee-create-fname').fill('New');await page.locator('#employee-create-lname').fill('Employee');
 assert.equal(await page.locator('#employee-create-status').inputValue(),'Inactive');
 let creates=0;
 await page.route('**/api/employees',async route=>{
  if(route.request().method()==='POST'){creates++;await new Promise(r=>setTimeout(r,100));}
  return route.continue();
 });
 await page.locator('#employee-create').evaluate(form=>{form.requestSubmit();form.requestSubmit();});
 await page.getByText('Employee record saved: EMP-0000. A linked login account must be provisioned separately.',{exact:true}).waitFor();
 assert.equal(creates,1);
 assert.equal(Number((await pg.query("SELECT count(*) FROM employee_auth_link WHERE employee_id='EMP-0000'")).rows[0].count),0);
 await page.getByRole('cell',{name:'New Employee',exact:true}).waitFor();
 await page.unroute('**/api/employees');
 await page.getByRole('button',{name:'View / edit EMP-0000',exact:true}).click();
 await page.locator('#employee-edit-fname').fill('Corrected');
 const correction=page.waitForRequest(r=>r.method()==='PATCH'&&r.url().endsWith('/api/employees/EMP-0000'));
 await page.getByRole('button',{name:'Save employee corrections',exact:true}).click();
 assert.deepEqual((await correction).postDataJSON(),{fname:'Corrected'});
 await page.getByText('Employee corrections saved.',{exact:true}).waitFor();
 console.log('PASS: creation, assigned ID, inactive default, duplicate-submit prevention and partial correction');
 await page.locator('#employee-edit-status').selectOption('Active');
 page.once('dialog',dialog=>dialog.dismiss());
 await page.getByRole('button',{name:'Save employee corrections',exact:true}).click();
 assert.equal((await pg.query("SELECT status FROM employee WHERE employee_id='EMP-0000'")).rows[0].status,'Inactive');
 let confirmation='';
 page.once('dialog',async dialog=>{confirmation=dialog.message();await dialog.accept();});
 const statusChange=page.waitForResponse(r=>r.request().method()==='PATCH'&&r.url().endsWith('/api/employees/EMP-0000'));
 await page.getByRole('button',{name:'Save employee corrections',exact:true}).click();
 assert.equal((await statusChange).status(),200);
 assert.match(confirmation,/may prevent access/);
 assert.equal((await pg.query("SELECT status FROM employee WHERE employee_id='EMP-0000'")).rows[0].status,'Active');
 await page.locator('#employee-edit-position').selectOption('Sales Staff');
 page.once('dialog',dialog=>dialog.accept());
 const roleChange=page.waitForResponse(r=>r.request().method()==='PATCH'&&r.url().endsWith('/api/employees/EMP-0000'));
 await page.getByRole('button',{name:'Save employee corrections',exact:true}).click();
 assert.equal((await roleChange).status(),200);
 assert.equal((await pg.query("SELECT position FROM employee WHERE employee_id='EMP-0000'")).rows[0].position,'Sales Staff');
 await page.getByRole('button',{name:'View / edit EMP-0001',exact:true}).click();
 await page.locator('#employee-edit-position').waitFor();
 assert.equal(await page.locator('#employee-edit-position').isDisabled(),true);
 assert.equal(await page.locator('#employee-edit-status').isDisabled(),true);
 await page.locator('#employee-edit-fname').fill('Updated');
 const selfSave=page.waitForResponse(r=>r.request().method()==='PATCH'&&r.url().endsWith('/api/employees/EMP-0001'));
 await page.getByRole('button',{name:'Save employee corrections',exact:true}).click();await selfSave;
 await page.locator('.employee p').getByText('Updated Manager',{exact:true}).waitFor();
 console.log('PASS: confirmation cancel/accept, status persistence, self-access controls and refreshed manager name');
 await page.route('**/api/employees',async route=>{
  if(route.request().method()==='GET'){
   await new Promise(r=>setTimeout(r,300));
   return route.fulfill({status:503,json:{error:{code:'SERVICE_UNAVAILABLE',message:'sensitive error'}}});
  }
  return route.continue();
 },{times:1});
 await page.reload();
 await page.getByText('Loading employees…',{exact:true}).waitFor();
 await page.getByRole('button',{name:'Try again',exact:true}).click();
 await page.getByRole('cell',{name:'Corrected Employee',exact:true}).waitFor();
 await page.route('**/api/employees/EMP-0000',route=>route.request().method()==='PATCH'?route.fulfill({status:400,json:{error:{code:'INVALID_EMPLOYEE',message:'Check the employee profile.'}}}):route.continue(),{times:2});
 await page.getByRole('button',{name:'View / edit EMP-0000',exact:true}).click();
 await page.locator('#employee-edit-lname').fill('Rejected');
 await page.getByRole('button',{name:'Save employee corrections',exact:true}).click();
 await page.getByText('Check the employee profile.',{exact:true}).waitFor();
 await page.unroute('**/api/employees/EMP-0000');
 console.log('PASS: loading, safe read failure/retry and backend validation feedback');
 for(const [width,height]of [[1366,768],[768,1024],[390,844]]){
  await page.setViewportSize({width,height});
  await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0);});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:join(tmpdir(),'eggtrack-employees-'+width+'.png'),fullPage:true});
 }
 await page.setViewportSize({width:1366,height:768});
 console.log('PASS: employee list, create and detail layout at desktop/tablet/mobile widths');
 for(const role of ['Farm Worker','Inventory Staff','Sales Staff','Accountant']){
  await pg.query("UPDATE employee SET position=$1 WHERE employee_id='EMP-0001'",[role]);
  await page.reload();
  await page.getByText('Employee administration is limited to Farm Managers.',{exact:true}).waitFor();
  assert.equal(await page.locator('nav a[href="#employees"]').count(),0);
  assert.equal(await page.locator('#employee-create').count(),0);
  assert.equal(await page.locator('nav a[href="#dashboard"]').count(),1);
  assert.equal(await page.locator('nav a[href="#customers"]').count(),['Sales Staff','Accountant'].includes(role)?1:0);
 }
 await pg.query("UPDATE employee SET position='Farm Manager' WHERE employee_id='EMP-0001'");
 await page.reload();await page.getByRole('cell',{name:'Corrected Employee',exact:true}).waitFor();
 // A manager can lose access while the screen is open. Trigger a real denied detail read.
 await pg.query("UPDATE employee SET position='Farm Worker' WHERE employee_id='EMP-0001'");
 await page.getByRole('button',{name:'View / edit EMP-0000',exact:true}).click();
 await page.getByText('Employee administration is limited to Farm Managers.',{exact:true}).waitFor();
 assert.equal(await page.locator('nav a[href="#employees"]').count(),0);
 await pg.query("UPDATE employee SET position='Farm Manager' WHERE employee_id='EMP-0001'");
 await page.reload();await page.getByRole('cell',{name:'Corrected Employee',exact:true}).waitFor();
 await pg.query("UPDATE employee SET status='Inactive' WHERE employee_id='EMP-0001'");
 await page.getByRole('button',{name:'View / edit EMP-0000',exact:true}).click();
 await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
 assert.equal(await page.locator('#employees-page').count(),0);
 assert.equal(await page.locator('nav').count(),0);
 console.log('PASS: all non-manager navigation, live fixture demotion and inactive-manager handling clear protected employee data');
 await pg.query("UPDATE employee SET status='Active' WHERE employee_id='EMP-0001'");
 await login();await openEmployees();
 await page.getByRole('cell',{name:'Corrected Employee',exact:true}).waitFor();
 await page.getByRole('button',{name:'Sign out',exact:true}).click();
 await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
 // A real auth session with no active employee link must show a useful denial.
 await pg.query("DELETE FROM employee_auth_link WHERE employee_id='EMP-0001'");
 await page.locator('#login-email').fill('qa@example.invalid');await page.locator('#login-password').fill('fixture-password');
 await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.getByText('Your account is not linked to an active employee. Contact the farm administrator.',{exact:true}).waitFor();
 assert.equal(await page.locator('nav').count(),0);
 console.log('PASS: unlinked account receives visible denial and no protected navigation');
 assert.deepEqual(errors,[]);
 console.log('PASS: restored active login, explicit sign-out and zero browser runtime errors');
}finally{
 await browser?.close();
 if(server)await new Promise(r=>server.close(r));
 await pg.close();
}

