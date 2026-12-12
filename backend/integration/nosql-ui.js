import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {createRequire} from 'node:module';
import {readFileSync} from 'node:fs';
import {fileURLToPath} from 'node:url';
import express from 'express';
import {MongoClient} from 'mongodb';
import {createNosqlDatabase,definitions} from '../src/nosql.js';
import {createFinalApp} from '../src/final-api.js';
const require=createRequire(import.meta.url),{PGlite}=require('../../.tmp/pg-qa/node_modules/@electric-sql/pglite'),{chromium}=require('../../.tmp/browser-qa/node_modules/playwright');
const pg=new PGlite(),mongo=new MongoClient('mongodb://127.0.0.1:27017',{serverSelectionTimeoutMS:3000}),dbname='eggtrack_test_'+randomUUID().replaceAll('-','');
let server,browser,service;
const uid='11111111-1111-4111-8111-111111111111',enc=v=>Buffer.from(JSON.stringify(v)).toString('base64url');
const token=enc({alg:'HS256',typ:'JWT'})+'.'+enc({sub:uid,exp:Math.floor(Date.now()/1000)+3600,role:'authenticated'})+'.'+enc('fixture');
try{
 await pg.exec('CREATE ROLE anon;CREATE ROLE authenticated;');await pg.exec(readFileSync(new URL('../../supabase/initial_schema_reviewed.sql',import.meta.url),'utf8'));
 await pg.exec(`CREATE TABLE employee_auth_link(auth_user_id uuid PRIMARY KEY,employee_id char(8) UNIQUE REFERENCES employee);INSERT INTO employee(employee_id,fname,lname,position,status) VALUES('EMP-0001','QA','Manager','Farm Manager','Active');INSERT INTO employee_auth_link VALUES('${uid}','EMP-0001');`);
 await mongo.connect();const d=mongo.db(dbname);for(const [name,def] of Object.entries(definitions)){await d.createCollection(name);await d.collection(name).createIndex({[def.id]:1},{unique:true});}
 await d.collection('customers').insertOne({Customer_ID:'CUS-ORIGINAL',Customer_Name:'Fixture',Contact_No:'09123456789'});
 service=createNosqlDatabase({MONGODB_ENABLED:'true',MONGODB_URI:'mongodb://127.0.0.1:27017',MONGODB_DB_NAME:dbname});
 const app=createFinalApp({query:(s,v)=>pg.query(s,v),write:fn=>pg.transaction(fn)},{getUser:async value=>value===token?{data:{user:{id:uid}}}:{error:{status:401}}},{nosql:service});
 app.use(express.static(fileURLToPath(new URL('../../frontend/dist',import.meta.url))));server=app.listen(0,'127.0.0.1');await new Promise(r=>server.once('listening',r));const base='http://127.0.0.1:'+server.address().port;
 browser=await chromium.launch({channel:'msedge',headless:true});const page=await browser.newPage();page.setDefaultTimeout(10000);const errors=[];page.on('pageerror',e=>errors.push(e.message));
 await page.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin===base)return route.continue();if(url.pathname==='/auth/v1/token')return route.fulfill({json:{access_token:token,token_type:'bearer',expires_in:3600,refresh_token:'fixture-refresh',user:{id:uid,aud:'authenticated',email:'qa@example.invalid',role:'authenticated',app_metadata:{},user_metadata:{},identities:[],created_at:new Date().toISOString()}}});if(url.pathname==='/auth/v1/logout')return route.fulfill({json:{}});return route.abort();});
 await page.goto(base);await page.locator('#login-email').fill('qa@example.invalid');await page.locator('#login-password').fill('fixture-password');await page.getByRole('button',{name:'Sign in',exact:true}).click();await page.getByRole('heading',{name:'Dashboard',level:1,exact:true}).waitFor();
 await page.evaluate(()=>{location.hash='#nosql';});await page.getByText('MongoDB: Connected',{exact:true}).waitFor();await page.locator('#nosql-collection').selectOption('customers');await page.getByText('CUS-ORIGINAL',{exact:true}).waitFor();
 await page.getByRole('button',{name:'View',exact:true}).first().click();assert.equal(await page.getByRole('button',{name:'Delete document'}).count(),0);
 await page.getByRole('button',{name:'Add document',exact:true}).click();await page.locator('[name="Customer_ID"]').fill('CUS-TEST');await page.locator('[name="Customer_Name"]').fill('Test Customer');await page.locator('[name="Contact_No"]').fill('09123456789');await page.getByRole('button',{name:'Create document',exact:true}).click();
 await page.getByText('CUS-TEST',{exact:true}).waitFor();await page.getByRole('row').filter({hasText:'CUS-TEST'}).getByRole('button',{name:'View'}).click();await page.locator('[name="Customer_Name"]').fill('Corrected');await page.getByRole('button',{name:'Save changes',exact:true}).click();await page.getByRole('row').filter({hasText:'CUS-TEST'}).getByRole('button',{name:'View'}).click();assert.equal(await page.locator('[name="Customer_Name"]').inputValue(),'Corrected');
 page.once('dialog',d=>d.accept());await page.getByRole('button',{name:'Delete document',exact:true}).click();await page.getByText('CUS-TEST',{exact:true}).waitFor({state:'hidden'});
 for(const [width,height] of [[1366,768],[768,1024],[390,844]]){await page.setViewportSize({width,height});assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth+1));}
 assert.equal(await d.collection('customers').countDocuments(),1);assert.deepEqual(errors,[]);console.log('PASS: real disposable MongoDB page browse/create/edit/delete, original preservation and three widths');
}finally{await browser?.close();if(server)await new Promise(r=>server.close(r));await service?.close();if(mongo.topology?.isConnected())await mongo.db(dbname).dropDatabase();await mongo.close();await pg.close();}
