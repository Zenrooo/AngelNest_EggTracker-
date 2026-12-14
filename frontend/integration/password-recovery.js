// Exercises the built page with a local asset server and intercepted Auth requests.
import test from 'node:test';
import assert from 'node:assert/strict';
import express from 'express';
import {createRequire} from 'node:module';
import {fileURLToPath} from 'node:url';
const {chromium}=createRequire(import.meta.url)('../../.tmp/browser-qa/node_modules/playwright');
test('recovery request, invalid and expired links, confirmed update and session isolation',async()=>{
  const app=express();
  app.use(express.static(fileURLToPath(new URL('../dist/',import.meta.url))));
  const server=app.listen(0,'127.0.0.1');
  await new Promise(resolve=>server.once('listening',resolve));
  const base='http://127.0.0.1:'+server.address().port;
  let browser,requests=0,updates=0,verifications=0;
  try{
    browser=await chromium.launch({channel:'msedge',headless:true});
    const page=await browser.newPage({viewport:{width:390,height:844}});
    page.setDefaultTimeout(5000);
    const user={id:'11111111-1111-4111-8111-111111111111',email:'fixture@example.invalid',aud:'authenticated',app_metadata:{},user_metadata:{},identities:[]};
    const enc=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
    const jwt=[enc({alg:'HS256'}),enc({sub:user.id,exp:Math.floor(Date.now()/1000)+3600}),enc('fixture')].join('.');
    await page.route('**/*',async route=>{
      const req=route.request(),url=new URL(req.url());
      if(url.origin===base)return route.continue();
      if(url.pathname==='/auth/v1/recover'){
        assert.equal(url.searchParams.get('redirect_to'),base+'/recovery.html');requests++;return route.fulfill({json:{}});
      }
      if(url.pathname==='/auth/v1/verify'){
        verifications++;const body=req.postDataJSON();assert.equal(body.type,'recovery');
        if(body.token_hash==='e'.repeat(64))return route.fulfill({status:403,json:{message:'expired'}});
        assert.equal(body.token_hash,'a'.repeat(64));
        return route.fulfill({json:{user,access_token:jwt,refresh_token:'fixture-refresh',token_type:'bearer',expires_in:3600}});
      }
      if(url.pathname==='/auth/v1/user'&&req.method()==='PUT'){updates++;return route.fulfill({json:user});}
      if(url.pathname==='/auth/v1/logout')return route.fulfill({json:{}});
      return route.abort();
    });
    async function visit(fragment=''){await page.goto('about:blank');await page.goto(base+'/recovery.html'+fragment);}
    await visit();await page.getByLabel('Account email').fill(user.email);await page.getByRole('button',{name:'Send reset link'}).click();
    await page.getByText(/If this email is eligible/).waitFor();assert.equal(requests,1);
    await visit('#type=invite');await page.getByText(/invalid or has expired/).waitFor();assert.equal(page.url(),base+'/recovery.html');
    await visit('#token_hash='+'e'.repeat(64));await page.getByRole('button',{name:'Continue password reset'}).click();
    await page.getByText(/invalid or has expired/).waitFor();
    await visit('#token_hash='+'a'.repeat(64));await page.getByRole('button',{name:'Continue password reset'}).click();
    await page.getByText('Reset password for '+user.email).waitFor();
    await page.locator('#password').fill('fixture-new-password');await page.locator('#confirm').fill('mismatched-password');
    await page.getByRole('button',{name:'Save new password'}).click();await page.getByText('Enter matching passwords.').waitFor();assert.equal(updates,0);
    await page.locator('#confirm').fill('fixture-new-password');await page.getByRole('button',{name:'Save new password'}).click();
    await page.getByText(/Password updated/).waitFor();assert.equal(updates,1);assert.equal(verifications,2);
    await page.reload();assert.equal(await page.locator('#password').count(),0);
    assert.equal(await page.evaluate(()=>sessionStorage.length+localStorage.length),0);
  }finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
});
