// Built UI -> actual Express/service -> disposable PostgreSQL. No environment files or real providers.
import assert from 'node:assert/strict';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {tmpdir} from 'node:os';
import express from 'express';
import {createFinalApp} from '../src/final-api.js';
const require=createRequire(import.meta.url);
const {PGlite}=require('../../.tmp/pg-qa/node_modules/@electric-sql/pglite');
const {chromium}=require('../../.tmp/browser-qa/node_modules/playwright');
const pg=new PGlite();
let server,browser,base,time=Date.now(),mode='sent',sends=0,passwordUpdates=0,passwordFailure=false;
const passwords=ids=>ids.map(()=> 'fixture-password');
const ids=['11111111-1111-4111-8111-111111111111','22222222-2222-4222-8222-222222222222','33333333-3333-4333-8333-333333333333'];
const enc=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
const tokens=ids.map(sub=>enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub,exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})+'.'+enc('fixture'));
const users=ids.map((id,index)=>({id,email:['manager','employee','wrong'][index]+'@example.invalid',email_confirmed_at:'2026-12-11T00:00:00Z',aud:'authenticated',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:new Date().toISOString()}));
let providerPasswords=passwords(ids);
const auth={getUser:async token=>tokens.includes(token)?{data:{user:users[tokens.indexOf(token)]}}:{error:{status:401}}};
const admin={send:async(_email,context)=>{
 assert.match(context.invitationId,/^[0-9a-f-]{36}$/);sends++;
 return mode==='unknown'?{kind:'unknown'}:mode==='failed'?{kind:'not_sent'}:{kind:'sent',userId:ids[1]};
},lookup:async id=>({id,email:users[1].email,confirmed:Boolean(users[1].email_confirmed_at)})};
const errors=[];
async function start(enabled=true){
 if(server)await new Promise(r=>server.close(r));
 const app=createFinalApp({query:(s,v)=>pg.query(s,v),write:fn=>pg.transaction(fn)},auth,{invitations:{enabled,admin,clock:()=>time}});
 const dist=fileURLToPath(new URL('../../frontend/dist',import.meta.url));
 app.use(express.static(dist));app.get('/invite/accept',(_req,res)=>res.sendFile(join(dist,'index.html')));
 server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));base='http://127.0.0.1:'+server.address().port;
}
async function reset(){
 await pg.exec("DELETE FROM employee_invitation; DELETE FROM employee_auth_link WHERE employee_id='EMP-0002'; UPDATE employee SET status='Active' WHERE employee_id='EMP-0002';");
 time=Date.now();mode='sent';sends=0;passwordUpdates=0;passwordFailure=false;providerPasswords=passwords(ids);users[1].email='employee@example.invalid';users[1].email_confirmed_at='2026-12-11T00:00:00Z';
 await start();
}
async function pageFor(){
 const context=await browser.newContext({viewport:{width:1366,height:900}});const page=await context.newPage();page.setDefaultTimeout(8000);
 page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',async route=>{
  const request=route.request(),url=new URL(request.url());
  if(url.origin===base){
   if(url.pathname.startsWith('/api/'))assert.doesNotMatch(request.postData() || '',/password|access_token|refresh_token/);
   return route.continue();
  }
  let index=tokens.indexOf((request.headers().authorization || '').replace('Bearer ',''));
  if(url.pathname==='/auth/v1/token'){
   const data=request.postDataJSON();index=users.findIndex(u=>u.email===data.email);
   if(index<0 || data.password!==providerPasswords[index])return route.fulfill({status:400,json:{code:'invalid_credentials',msg:'Invalid fixture credentials'}});
   return route.fulfill({json:{access_token:tokens[index],token_type:'bearer',expires_in:3600,refresh_token:'fixture-refresh',user:users[index]}});
  }
  if(url.pathname==='/auth/v1/user'&&index>=0){
   if(request.method()!=='GET'){
    assert.equal(typeof request.postDataJSON().password,'string');
    if(passwordFailure)return route.fulfill({status:422,json:{code:'weak_password',msg:'Fixture password rejection'}});
    passwordUpdates++;providerPasswords[index]=request.postDataJSON().password;
   }
   return route.fulfill({json:users[index]});
  }
  if(url.pathname==='/auth/v1/logout')return route.fulfill({json:{}});
  return route.abort();
 });
 return {page,context};
}
async function login(page,index=0,password='fixture-password'){
 await page.goto(base);await page.locator('#login-email').fill(users[index].email);await page.locator('#login-password').fill(password);
 await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByRole('heading',{name:'Dashboard',exact:true,level:1}).waitFor();
}
async function employee(page){
 await page.evaluate(()=>{location.hash='#employees';});
 await page.getByRole('button',{name:'View / edit EMP-0002',exact:true}).click();
 await page.locator('#employee-invitation-email').waitFor();
}
async function request(page){
 await page.locator('#employee-invitation-email').fill(users[1].email);
 await page.getByRole('button',{name:'Request invitation',exact:true}).click();
 await page.locator('.employee-invitation strong').waitFor();
 return (await pg.query('SELECT invitation_id FROM employee_invitation ORDER BY created_at DESC LIMIT 1')).rows[0].invitation_id;
}
function callback(id,index=1){return base+'/invite/accept?invitation_id='+id+'#type=invite&access_token='+tokens[index]+'&refresh_token=fixture-refresh';}
async function recipient(id,index=1){
 const fixture=await pageFor();await fixture.page.goto(callback(id,index));return fixture;
}
try{
 await pg.exec('CREATE ROLE anon; CREATE ROLE authenticated;');
 await pg.exec(readFileSync(new URL('../../supabase/initial_schema_reviewed.sql',import.meta.url),'utf8'));
 await pg.exec(`CREATE SCHEMA auth;CREATE TABLE auth.users(id uuid PRIMARY KEY);
  CREATE TABLE employee_auth_link(auth_user_id uuid PRIMARY KEY REFERENCES auth.users(id),employee_id char(8) UNIQUE REFERENCES employee);
  INSERT INTO auth.users VALUES('${ids[0]}'),('${ids[1]}'),('${ids[2]}');
  INSERT INTO employee(employee_id,fname,lname,position,status) VALUES('EMP-0001','Manager','Fixture','Farm Manager','Active'),('EMP-0002','Recipient','Fixture','Farm Worker','Active');
  INSERT INTO employee_auth_link VALUES('${ids[0]}','EMP-0001');`);
 await pg.exec(readFileSync(new URL('../../supabase/proposals/employee_invitations.sql',import.meta.url),'utf8'));
 browser=await chromium.launch({channel:'msedge',headless:true});
 await reset();let {page,context}=await pageFor();await login(page);await employee(page);
 await page.locator('#employee-invitation-email').fill('invalid');await page.getByRole('button',{name:'Request invitation',exact:true}).click();
 await page.getByText('Enter a valid email address of up to 254 characters.',{exact:true}).waitFor();assert.equal(sends,0);
 // Commit the POST then lose its response: the next page must reuse the same UUID.
 const keys=[];let lose=true;
 await page.route('**/api/employees/EMP-0002/invitations',async route=>{
  if(route.request().method()!=='POST')return route.continue();
  keys.push(route.request().headers()['idempotency-key']);
  if(lose){lose=false;await route.fetch();return route.abort();}return route.continue();
 });
 await page.locator('#employee-invitation-email').fill(users[1].email);
 await page.locator('#employee-invitation-form').evaluate(f=>{f.requestSubmit();f.requestSubmit();});
 await page.getByText(/Use the same request again to check its outcome/).waitFor();assert.equal(sends,1);
 await page.reload();await page.getByRole('button',{name:'View / edit EMP-0002',exact:true}).click();
 await page.getByRole('button',{name:'Check same request again',exact:true}).click();
 await page.getByText('Request recorded. Status: Awaiting acceptance.',{exact:true}).waitFor();
 assert.equal(keys.length,2);assert.equal(keys[0],keys[1]);assert.equal(sends,1);
 for(const [width,height]of [[1366,900],[768,1024],[390,844]]){
  await page.setViewportSize({width,height});await page.evaluate(()=>{document.activeElement?.blur();window.scrollTo(0,0);});
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:join(tmpdir(),'eggtrack-invitations-'+width+'.png'),fullPage:true});
 }
 await page.setViewportSize({width:1366,height:900});
 page.once('dialog',d=>d.dismiss());await page.getByRole('button',{name:'Revoke invitation',exact:true}).click();
 assert.equal((await pg.query('SELECT state FROM employee_invitation')).rows[0].state,'sent');
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Revoke invitation',exact:true}).click();
 await page.getByText('Revoked',{exact:true}).waitFor();
 const revoked=(await pg.query('SELECT invitation_id FROM employee_invitation')).rows[0].invitation_id;
 let other=await recipient(revoked);await other.page.getByText(/This invitation is expired or revoked/).waitFor();assert.equal(passwordUpdates,0);await other.context.close();
 await context.close();console.log('PASS: manager controls, validation, duplicate guard, lost-response UUID recovery, status, confirmed revocation and three responsive widths');
 for(const result of ['unknown','failed']){
  await reset();mode=result;({page,context}=await pageFor());await login(page);await employee(page);await request(page);
  await page.getByText(result==='unknown'?'Requires reconciliation':'Failed',{exact:true}).waitFor();
  assert.equal(await page.getByRole('button',{name:'Retry failed delivery',exact:true}).count(),result==='failed'?1:0);
  if(result==='failed'){
   mode='sent';await page.getByRole('button',{name:'Retry failed delivery',exact:true}).click();await page.getByText('Awaiting acceptance',{exact:true}).waitFor();assert.equal(sends,2);
  }else{await page.getByRole('button',{name:'Check delivery status',exact:true}).click();await page.getByText('Invitation status updated.',{exact:true}).waitFor();assert.equal(sends,1);}
  await context.close();
 }
 console.log('PASS: proven failure allows explicit retry; uncertain outcome offers reconciliation without resend');
 // Recipient identity checks run before any password update.
 for(const condition of ['wrong','unconfirmed','mismatch','expired','inactive']){
  await reset();({page,context}=await pageFor());await login(page);await employee(page);const id=await request(page);await context.close();
  if(condition==='unconfirmed')users[1].email_confirmed_at=null;
  if(condition==='mismatch')users[1].email='mismatch@example.invalid';
  if(condition==='expired')time+=3600001;
  if(condition==='inactive')await pg.query("UPDATE employee SET status='Inactive' WHERE employee_id='EMP-0002'");
  other=await recipient(id,condition==='wrong'?2:1);await other.page.locator('[data-setup-content] [role="alert"]').waitFor();
  assert.equal(await other.page.locator('#setup-password').count(),0);assert.equal(passwordUpdates,0);
  assert.equal(Number((await pg.query("SELECT count(*) FROM employee_auth_link WHERE employee_id='EMP-0002'")).rows[0].count),0);
  await other.context.close();
 }
 console.log('PASS: wrong recipient, unverified/mismatched email, expiration and inactive employee denied before password setup');
 await reset();({page,context}=await pageFor());await login(page);await employee(page);const id=await request(page);await context.close();
 other=await recipient(id);page=other.page;await page.locator('#setup-password').waitFor();
 assert.doesNotMatch(page.url(),/access_token|refresh_token|#|code=/);
 await page.setViewportSize({width:390,height:844});
 await page.screenshot({path:join(tmpdir(),'eggtrack-invitation-password-390.png'),fullPage:true});
 await page.locator('#setup-password').fill('short');await page.locator('#setup-confirm').fill('short');
 await page.getByRole('button',{name:'Complete employee setup',exact:true}).click();await page.getByText(/Use at least 8 characters/).waitFor();assert.equal(passwordUpdates,0);
 passwordFailure=true;
 await page.locator('#setup-password').fill('fixture-new-password');await page.locator('#setup-confirm').fill('fixture-new-password');
 await page.getByRole('button',{name:'Complete employee setup',exact:true}).click();await page.getByText(/Password update failed/).waitFor();
 assert.equal(Number((await pg.query("SELECT count(*) FROM employee_auth_link WHERE employee_id='EMP-0002'")).rows[0].count),0);
 passwordFailure=false;
 await page.locator('#setup-password').fill('fixture-new-password');await page.locator('#setup-confirm').fill('fixture-new-password');
 await page.locator('#invitation-setup').evaluate(f=>{f.requestSubmit();f.requestSubmit();});
 await page.getByRole('button',{name:'Open EggTrack',exact:true}).waitFor();assert.equal(passwordUpdates,1);
 assert.equal(Number((await pg.query("SELECT count(*) FROM employee_auth_link WHERE employee_id='EMP-0002'")).rows[0].count),1);
 for(const [width,height]of [[1366,900],[768,1024],[390,844]]){
  await page.setViewportSize({width,height});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));
  await page.screenshot({path:join(tmpdir(),'eggtrack-invitation-setup-'+width+'.png'),fullPage:true});
 }
 await page.getByRole('button',{name:'Open EggTrack',exact:true}).click();await page.getByRole('heading',{name:'Dashboard',level:1,exact:true}).waitFor();
 assert.equal(await page.locator('nav a[href="#employees"]').count(),0);
 await page.evaluate(()=>{location.hash='#expenses';});
 await page.getByText("Your account doesn't have permission to view expenses.",{exact:true}).waitFor();
 assert.equal(await page.locator('#expense-form').count(),0);
 await page.evaluate(()=>{location.hash='#dashboard';});
 await page.reload();await page.getByRole('heading',{name:'Dashboard',level:1,exact:true}).waitFor();
 assert.equal(await page.evaluate(()=>Object.keys(localStorage).length),0);
 assert.doesNotMatch(await page.evaluate(()=>JSON.stringify(sessionStorage)),/fixture-new-password/);
 const statuses=await page.evaluate(async()=>Promise.all(['/api/employees','/api/expenses'].map(async path=>{
  const session=JSON.parse(Object.values(sessionStorage).find(v=>v.includes('access_token')));
  return (await fetch(path,{headers:{Authorization:'Bearer '+session.access_token}})).status;
 })));
 assert.deepEqual(statuses,[403,403]);
 // Return to acceptance with a linked session: no second password update or link.
 await page.goto(base+'/invite/accept?invitation_id='+id);await page.getByText('This invitation has already been accepted.',{exact:true}).waitFor();assert.equal(passwordUpdates,1);
 await page.goto(base);await page.getByRole('heading',{name:'Dashboard',level:1,exact:true}).waitFor();
 await page.setViewportSize({width:1366,height:900});await page.getByRole('button',{name:'Sign out',exact:true}).click();
 await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();await login(page,1,'fixture-new-password');
 await pg.query("UPDATE employee SET status='Inactive' WHERE employee_id='EMP-0002'");await page.reload();await page.getByRole('heading',{name:'Sign in',exact:true}).waitFor();
 await other.context.close();
 console.log('PASS: password setup only at fake Auth, atomic account link, database role, no privilege elevation, tab restoration, repeat rejection, sign-out/sign-in and inactive access denial');
 // Existing-account route does not unnecessarily reset the existing password.
 await reset();({page,context}=await pageFor());await login(page);await employee(page);const existingId=await request(page);await context.close();
 ({page,context}=await pageFor());await page.goto(base+'/invite/accept?invitation_id='+existingId);
 await page.locator('#invitation-signin-email').fill(users[1].email);await page.locator('#invitation-signin-password').fill('fixture-password');
 await page.getByRole('button',{name:'Sign in to review invitation',exact:true}).click();await page.locator('#invitation-setup').waitFor();
 assert.equal(await page.locator('#setup-password').count(),0);
 await page.getByRole('button',{name:'Complete employee setup',exact:true}).click();await page.getByRole('button',{name:'Open EggTrack',exact:true}).waitFor();assert.equal(passwordUpdates,0);
 await context.close();console.log('PASS: existing-account acceptance preserves the existing password');
 await reset();await start(false);({page,context}=await pageFor());await login(page);await page.evaluate(()=>{location.hash='#employees';});
 await page.getByRole('button',{name:'View / edit EMP-0002',exact:true}).click();
 await page.getByText('Employee invitations are disabled. Employee records can still be created and corrected.',{exact:true}).waitFor();
 assert.equal(await page.locator('#employee-invitation-form').count(),0);assert.equal(await page.locator('#employee-create').count(),1);await context.close();
 assert.deepEqual(errors,[]);console.log('PASS: default-disabled UI preserves employee creation; zero browser runtime errors; no real provider calls');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await pg.close();}
