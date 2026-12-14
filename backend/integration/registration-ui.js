// Real built UI/Express/PostgreSQL; all Supabase HTTP/admin operations are disposable fixtures.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import express from 'express';
import {createFinalApp} from '../src/final-api.js';
const require=createRequire(import.meta.url),{PGlite}=require('../../.tmp/pg-qa/node_modules/@electric-sql/pglite'),{chromium}=require('../../.tmp/browser-qa/node_modules/playwright');
const pg=new PGlite();let server,browser,base,signups=0;
const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333'];
const enc=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
const tokens=ids.map(sub=>enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub,exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})+'.'+enc('fixture'));
const users=ids.map((id,i)=>({id,email:['manager','applicant','rejected'][i]+'@example.invalid',email_confirmed_at:i===0?'2026-12-11T00:00:00Z':null,aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{fname:'Applicant',lname:'Fixture'},identities:[],created_at:new Date().toISOString()}));
const providerPasswords=new Map([[users[0].email,'fixture-password']]);const errors=[];
async function start(enabled=true){
 if(server)await new Promise(r=>server.close(r));
 const app=createFinalApp({query:(s,v)=>pg.query(s,v),write:fn=>pg.transaction(fn)},{getUser:async token=>tokens.includes(token)?{data:{user:users[tokens.indexOf(token)]}}:{error:{status:401}}},
  {registrations:{enabled,identityProvider:{lookup:async id=>users.find(u=>u.id===id)}}});
 const dist=fileURLToPath(new URL('../../frontend/dist',import.meta.url));app.use(express.static(dist));
 for(const path of ['/register','/register/confirm','/register/status'])app.get(path,(_req,res)=>res.sendFile(join(dist,'index.html')));
 server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base='http://127.0.0.1:'+server.address().port;
}
async function pageFor(){
 const context=await browser.newContext({viewport:{width:1366,height:900}}),page=await context.newPage();page.setDefaultTimeout(10000);
 page.on('pageerror',error=>errors.push(error.message));
 await page.route('**/*',async route=>{
  const req=route.request(),url=new URL(req.url());
  if(url.origin===base){if(url.pathname.startsWith('/api'))assert.doesNotMatch(req.postData()||'',/password|access_token|refresh_token/);return route.continue();}
  if(url.pathname==='/auth/v1/signup'){
   const body=req.postDataJSON(),index=users.findIndex(u=>u.email===body.email);assert.ok(index>0);signups++;
   assert.deepEqual(Object.keys(body.data).sort(),['fname','lname']);
   assert.equal(new URL(url.searchParams.get('redirect_to')).pathname,'/register/confirm');
   users[index].user_metadata=body.data;providerPasswords.set(body.email,body.password);
   await pg.query('INSERT INTO auth.users(id) VALUES($1) ON CONFLICT DO NOTHING',[users[index].id]);
   return route.fulfill({json:{user:users[index]}});
  }
  if(url.pathname==='/auth/v1/token'){
   const body=req.postDataJSON(),index=users.findIndex(u=>u.email===body.email);
   if(index<0||providerPasswords.get(body.email)!==body.password)return route.fulfill({status:400,headers:{'X-Supabase-Api-Version':'2024-01-01'},json:{code:'invalid_credentials',msg:'Invalid fixture credentials'}});
   if(!users[index].email_confirmed_at)return route.fulfill({status:400,headers:{'X-Supabase-Api-Version':'2024-01-01','Access-Control-Expose-Headers':'X-Supabase-Api-Version'},json:{code:'email_not_confirmed',error_code:'email_not_confirmed',msg:'Email not confirmed'}});
   return route.fulfill({json:{access_token:tokens[index],token_type:'bearer',expires_in:3600,refresh_token:'fixture-refresh',user:users[index]}});
  }
  if(url.pathname==='/auth/v1/user'){
   const index=tokens.indexOf((req.headers().authorization||'').replace('Bearer ',''));
   if(index>=0)return route.fulfill({json:users[index]});
  }
  if(url.pathname==='/auth/v1/logout')return route.fulfill({json:{}});
  return route.abort();
 });
 return {page,context};
}
async function signin(page,index=0){
 await page.goto(base);await page.locator('#login-email').fill(users[index].email);await page.locator('#login-password').fill('fixture-password');await page.getByRole('button',{name:'Sign in',exact:true}).click();
}
async function signup(page,index){
 await page.goto(base);await page.getByRole('link',{name:'Create Account',exact:true}).click();await page.locator('#register-fname').fill('Applicant');await page.locator('#register-lname').fill('Fixture');await page.locator('#register-email').fill(users[index].email);await page.locator('#register-password').fill('fixture-password');await page.locator('#register-confirmation').fill('fixture-password');
 await page.locator('#registration-form').evaluate(f=>{f.requestSubmit();f.requestSubmit();});await page.getByRole('heading',{name:'Email verification required',exact:true}).waitFor();
}
async function verify(page,index){
 users[index].email_confirmed_at='2026-12-11T00:00:00Z';
 await page.goto(base+'/register/confirm#type=signup&access_token='+tokens[index]+'&refresh_token=fixture-refresh');
 await page.getByRole('button',{name:'Request employee access',exact:true}).waitFor();assert.doesNotMatch(page.url(),/access_token|refresh_token|#/);
 await page.locator('#registration-request').evaluate(f=>{f.requestSubmit();f.requestSubmit();});
 await page.getByText('Your registration is awaiting approval from the Farm Manager.',{exact:true}).waitFor();
}
try{
 await pg.exec('CREATE ROLE anon;CREATE ROLE authenticated;');await pg.exec(readFileSync(new URL('../../supabase/initial_schema_reviewed.sql',import.meta.url),'utf8'));
 await pg.exec(`CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);
  CREATE TABLE employee_auth_link(auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id),employee_id char(8) UNIQUE REFERENCES employee);
  INSERT INTO auth.users VALUES('${ids[0]}');
  INSERT INTO employee(employee_id,fname,lname,position,status) VALUES('EMP-0001','Manager','Fixture','Farm Manager','Active'),('EMP-0002','Applicant','Fixture','Farm Worker','Active');
  INSERT INTO employee_auth_link VALUES('${ids[0]}','EMP-0001');`);
 await pg.exec(readFileSync(new URL('../../supabase/proposals/employee_registrations.sql',import.meta.url),'utf8'));
 // Deliberately no invitation table: registration must not require its optional migration.
 await start();const windowStarted=Date.now();browser=await chromium.launch({channel:'msedge',headless:true});
 const applicant=await pageFor();let page=applicant.page;await page.goto(base+'/register');
 await page.locator('#registration-form').evaluate(f=>f.requestSubmit());await page.getByText('Enter 1 to 20 characters without control characters.',{exact:true}).waitFor();assert.equal(signups,0);
 for(const [width,height]of [[1366,900],[768,1024],[390,844]]){
  await page.setViewportSize({width,height});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await page.screenshot({path:join(tmpdir(),'eggtrack-signup-'+width+'.png'),fullPage:true});
 }
 await page.setViewportSize({width:1366,height:900});
 await page.locator('#register-fname').fill('Applicant');await page.locator('#register-lname').fill('Fixture');await page.locator('#register-email').fill(users[1].email);await page.locator('#register-password').fill('fixture-password');await page.locator('#register-confirmation').fill('different-password');
 await page.getByRole('button',{name:'Create Account',exact:true}).click();await page.getByText('The passwords must match.',{exact:true}).waitFor();assert.equal(signups,0);
 await signup(page,1);assert.equal(signups,1);assert.equal(Number((await pg.query('SELECT count(*) FROM employee_registration')).rows[0].count),0);
 await page.getByRole('button',{name:'Return to sign in',exact:true}).click();await signin(page,1);
 try{await page.getByText('Confirm your email address before signing in.',{exact:true}).waitFor();}
 catch{throw Error('Confirmation feedback: '+await page.locator('[data-status="login"]').textContent());}
 await verify(page,1);assert.equal(Number((await pg.query('SELECT count(*) FROM employee_registration')).rows[0].count),1);
 assert.equal(await page.locator('nav').count(),0);assert.equal(await page.evaluate(()=>localStorage.length),0);assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(sessionStorage)),/fixture-password/);
 await page.reload();await page.getByText('Your registration is awaiting approval from the Farm Manager.',{exact:true}).waitFor();
 await page.evaluate(()=>{location.hash='#dashboard';});assert.equal(await page.locator('nav').count(),0);
 console.log('PASS: signup validation, password confirmation, duplicate guard, confirmation required, verified request, pending reload and protected-data isolation');
 const manager=await pageFor();await signin(manager.page);await manager.page.getByRole('heading',{name:'Dashboard',exact:true,level:1}).waitFor();
 await manager.page.evaluate(()=>{location.hash='#employees';});
 await manager.page.getByRole('button',{name:'Review registration '+users[1].email,exact:true}).click();
 await manager.page.locator('#registration-employee').selectOption('EMP-0002');
 assert.equal(await manager.page.locator('#registration-employee option[value="EMP-0001"]').count(),0);
 for(const [width,height]of [[1366,900],[768,1024],[390,844]]){
  await manager.page.setViewportSize({width,height});await manager.page.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0);});assert.ok(await manager.page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));await manager.page.screenshot({path:join(tmpdir(),'eggtrack-registration-review-'+width+'.png'),fullPage:true});
 }
 await manager.page.setViewportSize({width:1366,height:900});
 manager.page.once('dialog',d=>d.dismiss());await manager.page.getByRole('button',{name:'Approve registration',exact:true}).click();assert.equal((await pg.query('SELECT state FROM employee_registration')).rows[0].state,'pending');
 manager.page.once('dialog',d=>d.accept());await manager.page.locator('#registration-approval').evaluate(f=>{f.requestSubmit();f.requestSubmit();});await manager.page.getByText('Registration approved.',{exact:true}).waitFor();
 assert.equal(Number((await pg.query("SELECT count(*) FROM employee_auth_link WHERE employee_id='EMP-0002'")).rows[0].count),1);
 await manager.page.locator('#registration-review-state').selectOption('approved');await manager.page.getByRole('cell',{name:users[1].email,exact:true}).waitFor();
 await page.getByRole('button',{name:'Check approval status',exact:true}).click();await page.getByRole('heading',{name:'Dashboard',exact:true,level:1}).waitFor();
 assert.equal(await page.locator('nav a[href="#employees"]').count(),0);
 await page.reload();await page.getByRole('heading',{name:'Dashboard',exact:true,level:1}).waitFor();
 await page.getByRole('button',{name:'Sign out',exact:true}).click();await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();await signin(page,1);await page.getByRole('heading',{name:'Dashboard',exact:true,level:1}).waitFor();
 console.log('PASS: manager review, explicit employee selection, confirmation, one account link, final status, approval refresh and normal worker sign-in/logout');
 // Independent applicants share one loopback IP. Use the next real rate window.
 await new Promise(resolve=>setTimeout(resolve,Math.max(0,61000-(Date.now()-windowStarted))));
 const rejected=await pageFor();await signup(rejected.page,2);await verify(rejected.page,2);
 await manager.page.locator('#registration-review-state').selectOption('pending');await manager.page.getByRole('button',{name:'Review registration '+users[2].email,exact:true}).click();
 manager.page.once('dialog',d=>d.accept());await manager.page.getByRole('button',{name:'Reject registration',exact:true}).click();await manager.page.getByText('Registration rejected.',{exact:true}).waitFor();
 await rejected.page.getByRole('button',{name:'Check approval status',exact:true}).click();await rejected.page.getByText('Your registration was rejected. Contact the Farm Manager for assistance.',{exact:true}).waitFor();assert.equal(await rejected.page.locator('nav').count(),0);
 // Rejected identities stay authenticated and see status after normal sign-in, not an Auth error.
 await rejected.page.getByRole('button',{name:'Sign out and return',exact:true}).click();await signin(rejected.page,2);await rejected.page.getByText('Your registration was rejected. Contact the Farm Manager for assistance.',{exact:true}).waitFor();
 await pg.query("UPDATE employee SET status='Inactive' WHERE employee_id='EMP-0002'");await page.reload();await page.getByText('Your linked employee access is unavailable. Contact the Farm Manager.',{exact:true}).waitFor();assert.equal(await page.locator('nav').count(),0);
 await applicant.context.close();await rejected.context.close();await manager.context.close();console.log('PASS: rejection remains denied across login; inactive approved employee has no protected navigation');
 await start(false);const disabled=await pageFor();await disabled.page.goto(base);await disabled.page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
 assert.equal(await disabled.page.getByRole('link',{name:'Create Account',exact:true}).count(),0);
 await disabled.page.goto(base+'/register');await disabled.page.getByText('Employee registration is disabled. Ask the farm administrator for access.',{exact:true}).waitFor();assert.equal(await disabled.page.locator('#registration-form').count(),0);
 await disabled.context.close();assert.deepEqual(errors,[]);console.log('PASS: default-disabled signup, no localStorage credentials, three widths and zero browser runtime errors; all provider traffic mocked');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await pg.close();}
