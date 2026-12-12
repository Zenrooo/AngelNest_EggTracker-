import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import express from 'express';
import {createFinalApp} from '../src/final-api.js';
const require=createRequire(import.meta.url),{PGlite}=require('../../.tmp/pg-qa/node_modules/@electric-sql/pglite'),{chromium}=require('../../.tmp/browser-qa/node_modules/playwright');
const pg=new PGlite(),uid='11111111-1111-4111-8111-111111111111',enc=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
const token=enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:uid,exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})+'.'+enc('fixture');
let server,browser,updates=0;
try{
 await pg.exec('CREATE ROLE anon;CREATE ROLE authenticated;');await pg.exec(readFileSync(new URL('../../supabase/initial_schema_reviewed.sql',import.meta.url),'utf8'));
 await pg.exec(`CREATE TABLE customer_auth_link(auth_user_id uuid PRIMARY KEY,customer_id char(8) UNIQUE REFERENCES customer);CREATE TABLE employee_auth_link(auth_user_id uuid PRIMARY KEY,employee_id char(8) UNIQUE REFERENCES employee);
 INSERT INTO customer VALUES('CUS-0001','First Fixture',NULL),('CUS-0002','Private Fixture',NULL);
 INSERT INTO customer_auth_link VALUES('${uid}','CUS-0001');
 INSERT INTO employee(employee_id,fname,lname,position,status) VALUES('EMP-0001','Manager','Fixture','Farm Manager','Active');
 INSERT INTO sale(sale_no,sale_date,sale_type,customer_id,employee_id,total_amount) VALUES('SAL-000001','2026-12-01','Walk-in','CUS-0001','EMP-0001',10),('SAL-000002','2026-12-02','Walk-in','CUS-0002','EMP-0001',20);`);
 const app=createFinalApp({query:(s,v)=>pg.query(s,v),write:fn=>pg.transaction(fn)},{getUser:async v=>v===token?{data:{user:{id:uid}}}:{error:{status:401}}});
 const dist=fileURLToPath(new URL('../../frontend/dist',import.meta.url));app.use(express.static(dist));app.get('/customer-portal',(_req,res)=>res.sendFile(join(dist,'index.html')));
 server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{const req=route.request(),url=new URL(req.url());if(url.origin===base){assert.doesNotMatch(req.postData()||'',/customer-new-secret/);return route.continue();}
  if(url.pathname==='/auth/v1/token')return route.fulfill({json:{access_token:token,token_type:'bearer',expires_in:3600,refresh_token:'fixture-refresh',user:{id:uid,aud:'authenticated',email:'fixture@example.invalid',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:new Date().toISOString()}}});
  if(url.pathname==='/auth/v1/user'){if(req.method()!=='GET')updates++;return route.fulfill({json:{id:uid,aud:'authenticated',email:'fixture@example.invalid',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:new Date().toISOString()}});}
  if(url.pathname==='/auth/v1/logout')return route.fulfill({json:{}});return route.abort();});
 await page.goto(base+'/customer-portal');await page.locator('#customer-login-email').fill('fixture@example.invalid');await page.locator('#customer-login-password').fill('fixture-password');await page.getByRole('button',{name:'Sign in',exact:true}).click();
 await page.getByText('First Fixture',{exact:true}).waitFor();await page.getByText('SAL-000001',{exact:true}).waitFor();assert.equal(await page.getByText('SAL-000002',{exact:true}).count(),0);assert.equal(await page.getByText('Private Fixture',{exact:true}).count(),0);
 await page.locator('#customer-new-password').fill('customer-new-secret');await page.locator('#customer-confirm-password').fill('customer-new-secret');await page.getByRole('button',{name:'Update password'}).click();await page.getByText('Password updated.',{exact:true}).waitFor();assert.equal(updates,1);
 await page.reload();await page.getByText('First Fixture',{exact:true}).waitFor();
 for(const [width,height] of [[1366,768],[768,1024],[390,844]]){await page.setViewportSize({width,height});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}
 await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByRole('heading',{name:'Customer sign in'}).waitFor();assert.deepEqual(errors,[]);
 console.log('PASS: fixture customer sign-in, own purchases only, password via Auth, reload, mobile layout and sign-out');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await pg.close();}
