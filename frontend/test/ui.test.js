import test from 'node:test';
import assert from 'node:assert/strict';
import {toCentavos,formatPeso,formatCentavos,todayLocalISO,formatDate,validationErrors,isDuplicateExpense,escapeHtml} from '../src/ui.js';
import {createApiClient,signInMessage} from '../src/api.js';
test('money formatting preserves decimal strings and negative centavos without floating point arithmetic',()=>{
  assert.equal(toCentavos('125.50'),12550n);
  assert.equal(formatPeso('125.50'),'₱125.50');
  assert.equal(formatCentavos(toCentavos('0.10')+toCentavos('0.20')),'₱0.30');
  assert.equal(formatCentavos(-1n),'-₱0.01');
  assert.equal(formatPeso('99999999999999.99'),'₱99,999,999,999,999.99');
  assert.throws(()=>toCentavos('1.234'));
});
test('Manila default date is correct before 8 AM and dates render unambiguously',()=>{
  assert.equal(todayLocalISO(new Date('2026-12-01T17:00:00Z')),'2026-12-02');
  assert.equal(todayLocalISO(new Date('2026-12-01T15:59:59Z')),'2026-12-01');
  assert.match(formatDate('2026-12-02'),/Dec.*2.*2026/);
  assert.equal(formatDate('2026-02-30'),'Date unavailable');
});
test('forms validate API IDs, positive money, whole quantities and duplicate expenses',()=>{
  const sizes=[{size_id:'SZ04',size_name:'Extra Large'}],categories=[{category_id:'CT02'}];
  const data={date:'2026-12-02',category_id:'CT02',description:' Receipts ',amount:'125.5'};
  assert.deepEqual(validationErrors('expense',data,sizes,categories),{});
  assert.ok(validationErrors('expense',{...data,amount:'0'},sizes,categories).amount);
  assert.ok(validationErrors('sale',{date:data.date,size_id:'SZ04',trays:'1.5'},sizes).trays);
  assert.ok(validationErrors('production',{date:data.date,SZ04:'0'},sizes).SZ04);
  assert.equal(isDuplicateExpense(data,[{expense_id:'EXP-000007',expense_date:data.date,category_id:'CT02',expense_desc:'Receipts',amount:'125.50'}]),true);
  assert.equal(escapeHtml('<script>"x"</script>'),'&lt;script&gt;&quot;x&quot;&lt;/script&gt;');
});
test('API wrapper retains opaque IDs, attaches the session and returns useful status errors',async()=>{
  let request,expired=0;
  const client=createApiClient({getSession:async()=>({data:{session:{access_token:'test-only-token'}}}),onUnauthorized:()=>expired++,fetcher:async(url,options)=>{
    request={url,options};return new Response(JSON.stringify({error:{code:'UNAUTHORIZED',message:'private internal detail'}}),{status:401});
  }});
  await assert.rejects(client('/expenses/EXP-000007',{method:'PATCH',body:JSON.stringify({expense_desc:'Corrected'})}),error=>error.status===401 && error.code==='UNAUTHORIZED' && !error.message.includes('private'));
  assert.equal(request.url,'/api/expenses/EXP-000007');assert.equal(expired,1);
  assert.equal(request.options.headers.Authorization,'Bearer test-only-token');
});
test('API wrapper distinguishes transport errors, hides server internals and handles empty 204',async()=>{
  const getSession=async()=>({data:{session:{access_token:'fixture'}}});
  await assert.rejects(createApiClient({getSession,fetcher:async()=>{throw new TypeError('sensitive transport details');}})('/sales'),e=>e.status===0 && e.message.startsWith("Can't reach"));
  await assert.rejects(createApiClient({getSession,fetcher:async()=>new Response(JSON.stringify({error:{message:'SQL secret'}}),{status:503})})('/sales'),e=>e.status===503 && !e.message.includes('SQL'));
  assert.equal(await createApiClient({getSession,fetcher:async()=>new Response(null,{status:204})})('/expenses/EXP-000007'),null);
  assert.equal(signInMessage({code:'invalid_credentials',status:400}),'Incorrect email or password.');
  assert.equal(signInMessage({code:'email_not_confirmed',status:400}),'Confirm your email address before signing in.');
});
