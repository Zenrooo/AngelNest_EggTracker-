import './style.css';
import { canViewCustomers, mountCustomers, mountCustomerSelector } from './customers.js';
import { canManageEmployees, mountEmployees } from './employees.js';
import { mountOrders } from './orders.js';
import { mountNosql } from './nosql.js';
import { mountCustomerPortal } from './customer-portal.js';
import { supabase, api, signInMessage, createApiClient } from './api.js';
import { invitationCallback } from './invitation-callback.js';
import { mountInvitationSetup } from './invitation-setup.js';
import { registrationPath, registrationCallback } from './registration-callback.js';
import { mountRegistration, registrationCapability } from './registrations.js';
import { escapeHtml as esc, formatQuantity as qty, formatPeso, formatCentavos, toCentavos, formatDate, todayLocalISO,
  validationErrors, isDuplicateExpense, setBusy, showStatus, renderEmpty, renderError } from './ui.js';

const root = document.querySelector('#app');
let invitationActive = Boolean(invitationCallback);
let customerPortalActive = window.location.pathname === '/customer-portal';
let registrationActive = registrationPath, disposeRegistration = null;
const pages = {
  dashboard: ['Dashboard', 'Stock and financial totals across all recorded dates.'],
  production: ['Egg production', 'Record daily egg collection by size.'],
  inventory: ['Inventory', 'Current available eggs, grouped by size.'],
  sales: ['Sales', 'Record tray sales and review completed sales.'],
  expenses: ['Expenses', 'Record farm costs and correct expense descriptions.'],
  customers: ['Customers', 'Customer records for farm sales.'],
  employees: ['Employees', 'Manage employee records and employment status.'],
  orders: ['Customer Orders', 'Review and fulfill online orders.'],
  nosql: ['NoSQL Database', 'ITCC 33 sample and coursework records.'],
};
const iconPaths = {
  dashboard:'<rect x="3" y="3" width="7" height="7" rx="1"/><rect x="14" y="3" width="7" height="7" rx="1"/><rect x="3" y="14" width="7" height="7" rx="1"/><rect x="14" y="14" width="7" height="7" rx="1"/>',
  production:'<path d="M19 14c0 4-3 7-7 7s-7-3-7-7S9 3 12 3s7 7 7 11Z"/>',
  inventory:'<path d="m3 7 9-4 9 4v10l-9 4-9-4V7Zm0 0 9 4 9-4M12 11v10"/>',
  sales:'<path d="M5 3h14v18l-3-2-4 2-4-2-3 2V3Zm4 5h6m-6 4h6m-6 4h3"/>',
  expenses:'<rect x="3" y="5" width="18" height="15" rx="2"/><path d="M3 10h18m-6 5h3M7 5V3h10v2"/>',
  customers:'<circle cx="12" cy="8" r="4"/><path d="M4 21v-2a8 8 0 0 1 16 0v2"/>',
  employees:'<circle cx="9" cy="8" r="3"/><path d="M3 21v-3a6 6 0 0 1 12 0v3M16 5a3 3 0 0 1 0 6M19 21v-3a6 6 0 0 0-2-4"/>',
  orders:'<path d="M5 3h14v18H5z M8 8h8 M8 12h8 M8 16h5"/>',
  nosql:'<ellipse cx="12" cy="5" rx="8" ry="3"/><path d="M4 5v14c0 2 16 2 16 0V5M4 12c0 2 16 2 16 0"/>',
};
const icon = name => `<svg class="icon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6" aria-hidden="true">${iconPaths[name]}</svg>`;
let employee = null, page = 'dashboard', generation = 0, loginMessage = '', signingOut = false, suppressLoginSignOut = false;
let editingId = null, salesPage = 0;
let disposeCustomers = null, customerSelector = null;
let disposeEmployees = null;
let disposeNosql = null, disposeOrders = null;
const pending = new Set(), feedback = new Map(), details = new Map();
const resources = Object.fromEntries(Object.entries({
  summary:['/dashboard','summary'], sizes:['/egg-sizes','eggSizes'], production:['/eggs','eggs'],
  inventory:['/inventory','inventory'], sales:['/sales','sales'], expenses:['/expenses','expenses'], categories:['/expense-categories','categories'],
}).map(([key,[path,property]]) => [key,{path,property,status:'idle',data:null,error:null,version:0,promise:null}]));
const can = kind => ({production:['Farm Manager','Farm Worker'], sale:['Farm Manager','Sales Staff'], sales:['Farm Manager','Sales Staff','Accountant'], expenses:['Farm Manager','Accountant']}[kind] || []).includes(employee?.position);
const values = key => resources[key].data || [];
const sizeName = id => values('sizes').find(row => row.size_id === id)?.size_name || id;
const categoryName = id => values('categories').find(row => row.category_id === id)?.category_name || id;
const region = name => `<div data-region="${name}"></div>`;
const statusRegion = key => `<p class="form-feedback" data-status="${key}" role="status" tabindex="-1"></p>`;
const numeric = text => ({text, numeric:true});
function table(caption, headings, rows, empty = 'No records yet.', foot = '') {
  if (!rows.length) return renderEmpty(empty);
  return `<div class="table-wrap" role="region" aria-label="${esc(caption)}" tabindex="0"><table><caption class="sr-only">${esc(caption)}</caption><thead><tr>${headings.map(h=>`<th scope="col"${h.numeric?' class="numeric"':''}>${esc(h.text || h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map((cell,i)=>`<td${headings[i]?.numeric?' class="numeric"':''}>${cell}</td>`).join('')}</tr>`).join('')}</tbody>${foot}</table></div>`;
}
function input(form, name, label, {type='text',value='',attrs='',hint='',prefix=''} = {}) {
  const id = `${form}-${name}`;
  return `<div class="field"><label for="${id}">${label}</label><div class="${prefix?'money-field':'input-wrap'}">${prefix?`<span aria-hidden="true">${prefix}</span>`:''}<input id="${id}" name="${name}" type="${type}" value="${esc(value)}" ${attrs} aria-describedby="${id}-hint ${id}-error"></div><p class="field-hint" id="${id}-hint">${hint}</p><p class="field-error" id="${id}-error"></p></div>`;
}
function select(form,name,label,rows,selectedKey,labelKey) {
  const id=`${form}-${name}`;
  return `<div class="field"><label for="${id}">${label}</label><select id="${id}" name="${name}" aria-describedby="${id}-error">${rows.map(row=>`<option value="${esc(row[selectedKey])}">${esc(row[labelKey])}</option>`).join('')}</select><p class="field-error" id="${id}-error"></p></div>`;
}
const dateInput = form => input(form,'date','Date',{type:'date',value:todayLocalISO(),attrs:'required'});
const submit = label => `<button class="button primary" type="submit">${label}</button>`;
function counted(count, singular) { return `${qty(count)} ${singular}${count===1?'':'s'}`; }
function historyCount(count, noun, limit=500) { return `<p class="history-count">${counted(count,noun)}${count>=limit?' shown (list limit reached)':''}</p>`; }
function saleRows(rows, detailed=false) {
  return rows.map(row=>{
    const d=details.get(row.sale_no);
    if(!detailed)return [esc(formatDate(row.sale_date)),esc(row.sale_type),esc(formatPeso(row.total_amount))];
    const line = key => d?.data?.lines.map(item=>esc(key(item))).join('<br>') || (d?.error?'<span>Unavailable</span>':'<span>Loading…</span>');
    return [esc(formatDate(row.sale_date)),line(item=>sizeName(item.size_id)),line(item=>`${qty(Math.floor(item.quantity/30))}${item.quantity%30?' + loose eggs':''}`),line(item=>qty(item.quantity)),esc(formatPeso(row.total_amount)),d?.error?`<button class="text-button" data-retry-sale="${esc(row.sale_no)}">Try again</button>`:''];
  });
}
const views = {
  stock:{keys:['summary'],render:()=>{
    const s=resources.summary.data;
    const items=[['Eggs produced',s.produced],['Available eggs',s.available],['Available trays',s.full_trays]];
    if(s.eggs_sold !== undefined)items.push(['Eggs sold',s.eggs_sold]);
    return `<div class="metrics">${items.map(([label,value])=>`<div class="metric"><h2>${label}</h2><strong>${qty(value)}</strong></div>`).join('')}</div>`;
  }},
  financial:{keys:['summary'],render:()=>{
    const s=resources.summary.data;
    if(s.revenue===undefined)return renderEmpty('Financial figures are limited to authorized staff.');
    const net=s.expenses===undefined?null:toCentavos(s.revenue)-toCentavos(s.expenses);
    return `<dl class="financial-summary"><div><dt>Sales revenue</dt><dd>${esc(formatPeso(s.revenue))}</dd></div>${s.expenses!==undefined?`<div><dt>Operating expenses</dt><dd>${esc(formatPeso(s.expenses))}</dd></div><div class="financial-net"><dt>Net result${net<0n?' (loss)':''}</dt><dd>${esc(formatCentavos(net))}</dd></div>`:''}</dl><p class="helper">Across all recorded dates.</p>`;
  }},
  recentSales:{keys:['sales'],render:()=>table('Recent sales',['Date','Sale type',numeric('Amount')],saleRows(values('sales').slice(0,5)), 'No sales recorded yet.')},
  recentExpenses:{keys:['expenses'],render:()=>table('Recent expenses',['Date','Description',numeric('Amount')],values('expenses').slice(0,5).map(row=>[esc(formatDate(row.expense_date)),esc(row.expense_desc),esc(formatPeso(row.amount))]),'No expenses recorded yet.')},
  productionForm:{keys:['sizes'],form:true,render:()=>values('sizes').length?`<form id="production-form" data-kind="production" novalidate>${dateInput('production')}<div class="quantity-grid">${values('sizes').map(size=>input('production',size.size_id,esc(size.size_name)+' eggs',{type:'number',value:'0',attrs:'min="0" max="1000000" step="1" inputmode="numeric" required'})).join('')}</div><p class="calculation" aria-live="polite">Total eggs: <output id="production-total">0</output></p>${statusRegion('production')}${submit('Save production record')}</form>`:renderEmpty('No egg sizes are available. Ask the farm administrator.')},
  productionHistory:{keys:['production','sizes'],render:()=>{
    const rows=values('production');
    return table('Production history',['Date',...values('sizes').map(s=>numeric(s.size_name)),numeric('Total')],rows.map(row=>[esc(formatDate(row.production_date)),...values('sizes').map(size=>qty(row.lines.find(line=>line.size_id===size.size_id)?.quantity||0)),qty(row.lines.reduce((sum,item)=>sum+item.quantity,0))]),'No production recorded yet.')+historyCount(rows.length,'production record');
  }},
  inventory:{keys:['inventory','sizes'],render:()=>{
    const rows=values('inventory'),total=rows.reduce((n,r)=>n+r.available_stock,0),trays=rows.reduce((n,r)=>n+Math.floor(r.available_stock/30),0),loose=rows.reduce((n,r)=>n+r.available_stock%30,0);
    const foot=`<tfoot><tr><th scope="row">Total</th><td class="numeric">${qty(loose)}</td><td class="numeric">${qty(trays)}</td><td class="numeric">${qty(total)}</td></tr></tfoot>`;
    return table('Available inventory',['Egg size',numeric('Loose eggs'),numeric('Full trays'),numeric('Total eggs')],rows.map(r=>[esc(sizeName(r.size_id)),qty(r.available_stock%30),qty(Math.floor(r.available_stock/30)),qty(r.available_stock)]),'No inventory recorded yet.',foot);
  }},
  saleForm:{keys:['sizes'],form:true,render:()=>values('sizes').length?`<form id="sale-form" data-kind="sale" novalidate>${dateInput('sale')}<div class="field"><label for="sale-type">Sale type</label><select id="sale-type" name="sale_type"><option value="Walk-in">Walk-in</option><option value="Online">Completed online sale</option></select><p class="helper">Online entries record completed sales.</p></div><div data-sale-customer-picker></div>${select('sale','size_id','Egg size',values('sizes'),'size_id','size_name')}${input('sale','trays','Trays sold',{type:'number',value:'1',attrs:'min="1" max="33333" step="1" inputmode="numeric" required',hint:'Each tray is 30 eggs. Stock is deducted when you save.'})}<p class="helper" id="sale-stock"></p><p class="calculation" aria-live="polite">Estimated total <output id="sale-total"></output></p>${statusRegion('sale')}${submit('Save sale')}</form>`:renderEmpty('No egg sizes are available. Ask the farm administrator.')},
  salesHistory:{keys:['sales','sizes'],render:()=>{
    const rows=values('sales'),start=salesPage*10;
    return table('Sales history',['Date','Egg size',numeric('Trays'),numeric('Eggs'),numeric('Amount'),''],saleRows(rows.slice(start,start+10),true),'No sales recorded yet.')+historyCount(rows.length,'sale')+(rows.length>10?`<div class="pagination"><button class="button secondary" data-sales-page="${salesPage-1}" ${salesPage===0?'disabled':''}>Previous</button><span>Page ${salesPage+1} of ${Math.ceil(rows.length/10)}</span><button class="button secondary" data-sales-page="${salesPage+1}" ${(start+10)>=rows.length?'disabled':''}>Next</button></div>`:'');
  }},
  expenseForm:{keys:['categories'],form:true,render:()=>values('categories').length?`<form id="expense-form" data-kind="expense" novalidate>${dateInput('expense')}${select('expense','category_id','Category',values('categories'),'category_id','category_name')}${input('expense','description','Description',{attrs:'maxlength="100" required',hint:'Up to 100 characters.'})}${input('expense','amount','Amount',{type:'text',prefix:'₱',attrs:'inputmode="decimal" required',hint:'Positive amount, up to two decimal places.'})}${statusRegion('expense')}${submit('Save expense')}</form>`:renderEmpty('No expense categories are available. Ask the farm administrator.')},
  expenseHistory:{keys:['expenses','categories'],render:()=>{
    const rows=values('expenses');
    return table('Expense history',['Date','Category','Description',numeric('Amount'),'Action'],rows.map(row=>[
      esc(formatDate(row.expense_date)),esc(categoryName(row.category_id)),editingId===row.expense_id?
        `<form id="edit-${esc(row.expense_id)}" class="inline-edit" data-kind="edit" data-expense-id="${esc(row.expense_id)}" novalidate>${input('edit', 'description','Description',{value:row.expense_desc,attrs:'maxlength="100" required'})}${statusRegion('edit')}<div class="inline-actions">${submit('Save')}<button class="button secondary" type="button" data-cancel-edit="${esc(row.expense_id)}">Cancel</button></div></form>`:esc(row.expense_desc),
      esc(formatPeso(row.amount)),editingId===row.expense_id?'':`<button class="text-button" data-edit-expense="${esc(row.expense_id)}">Edit description<span class="sr-only"> for ${esc(row.expense_id)}</span></button>`,
    ]),'No expenses recorded yet.')+historyCount(rows.length,'expense');
  }},
};
function panel(title,content,extra='') { return `<section class="panel ${extra}"><h2>${title}</h2>${content}</section>`; }
function pageContent() {
  if(page==='orders')return can('sale')?'<div id="orders-page"></div>':panel('Customer Orders',renderEmpty('Sales Staff or Farm Manager access is required.'));
  if(page==='nosql')return canManageEmployees(employee.position)?'<div id="nosql-page"></div>':panel('NoSQL Database',renderEmpty('Farm Manager access is required.'));
  if(page==='employees')return canManageEmployees(employee.position)?'<div id="employees-page"></div>':panel('Employees',renderEmpty('Employee administration is limited to Farm Managers.'));
  if(page==='customers')return canViewCustomers(employee.position)?'<div id="customers-page"></div>':panel('Customers',renderEmpty("Your account doesn't have permission to view customers."));
  if(page==='dashboard')return `${region('stock')}${panel('Financial summary',region('financial'))}<div class="dashboard-grid">${can('sales')?panel('Recent sales',`<a class="view-all" href="#sales">View all sales</a>${region('recentSales')}`):''}${can('expenses')?panel('Recent expenses',`<a class="view-all" href="#expenses">View all expenses</a>${region('recentExpenses')}`):''}</div>`;
  if(page==='production')return `<div class="work-grid${can('production')?'':' single-column'}">${can('production')?panel('Record production',region('productionForm'),'form-panel'):''}${panel('Production history',region('productionHistory'))}</div>`;
  if(page==='inventory')return panel('Available inventory',`<p class="helper">1 tray = 30 eggs. Full trays and loose eggs show how available stock divides into groups of 30.</p>${region('inventory')}<p class="helper">Packing eggs into trays isn't available in this version.</p>`);
  if(page==='sales')return can('sales')?`<div class="work-grid${can('sale')?'':' single-column'}">${can('sale')?panel('Record a sale',region('saleForm'),'form-panel'):''}${panel('Sales history',region('salesHistory'))}</div>`:panel('Sales',renderEmpty("Your account doesn't have permission to view sales."));
  return can('expenses')?`<div class="work-grid">${panel('Add expense',region('expenseForm'),'form-panel')}${panel('Expense history',region('expenseHistory'))}</div>`:panel('Expenses',renderEmpty("Your account doesn't have permission to view expenses."));
}
function paintRegions(forceName) {
  if(!employee)return;
  for(const container of root.querySelectorAll('[data-region]')) {
    const name=container.dataset.region,view=views[name];
    if(!view)continue;
    if(view.form && container.querySelector('form'))continue;
    if(name==='expenseHistory' && container.querySelector('.inline-edit') && forceName!==name)continue;
    const signature=view.keys.map(key=>resources[key].version).join(':')+(name==='salesHistory'?':'+salesPage+':'+[...details.values()].map(d=>d.version||0).join(','):'');
    if(container.dataset.version===signature && forceName!==name)continue;
    container.dataset.version=signature;
    const failed=view.keys.find(key=>resources[key].status==='error');
    if(failed)renderError(container,resources[failed].error.message,()=>loadResource(failed,true));
    else if(view.keys.some(key=>!['ready'].includes(resources[key].status)))container.innerHTML='<div class="region-state loading" role="status" aria-live="polite">Loading records…</div>';
    else container.innerHTML=view.render();
  }
  for(const [key,value] of feedback)showStatus(root.querySelector(`[data-status="${key}"]`),value.kind,value.message);
  for(const form of root.querySelectorAll('form'))if(pending.has(form.id))setBusy(form.querySelector('[type="submit"]'),true);
  updateCalculations();
  const picker=root.querySelector('[data-sale-customer-picker]');
  if(picker && !picker.dataset.mounted){
    picker.dataset.mounted='true';
    customerSelector?.dispose();
    customerSelector=mountCustomerSelector(picker,api);
  }
}
async function loadResource(key,force=false) {
  const resource=resources[key];
  if(resource.promise)return resource.promise;
  if(!force && resource.status==='ready')return;
  const epoch=generation;
  resource.status='loading';resource.error=null;resource.version++;paintRegions();
  resource.promise=(async()=>{
    try {const response=await api(resource.path);if(epoch===generation){resource.data=response[resource.property];resource.status='ready';}}
    catch(error){if(epoch===generation){resource.error=error;resource.status='error';}}
    finally{if(epoch===generation){resource.promise=null;resource.version++;paintRegions();}}
  })();
  await resource.promise;
  if(key==='sales' && employee && page==='sales')await hydrateSales();
}
async function hydrateSales() {
  if(page!=='sales'||resources.sales.status!=='ready')return;
  const epoch=generation;
  const needed=values('sales').slice(salesPage*10,salesPage*10+10).filter(row=>!details.has(row.sale_no));
  // Bounded detail reads keep the existing list response and avoid a 500-request burst.
  for(let start=0;start<needed.length;start+=3)await Promise.all(needed.slice(start,start+3).map(async row=>{
    const entry={data:null,error:null,version:0};details.set(row.sale_no,entry);
    try{entry.data=(await api('/sales/'+encodeURIComponent(row.sale_no))).sale;}catch(error){entry.error=error;}
    if(epoch===generation){entry.version++;paintRegions();}
  }));
}
function loadPage() {
  const keys={dashboard:['summary',...(can('sales')?['sales']:[]),...(can('expenses')?['expenses']:[])],production:['sizes','production'],inventory:['sizes','inventory'],sales:can('sales')?['sizes','inventory','sales']:[],expenses:can('expenses')?['categories','expenses']:[],customers:[],employees:[],nosql:[],orders:[]}[page];
  void Promise.all(keys.map(key=>loadResource(key))).then(()=>page==='sales'?hydrateSales():null);
}
function renderShell(focus=false) {
  disposeOrders?.();disposeOrders=null;
  disposeNosql?.();disposeNosql=null;
  disposeCustomers?.();disposeCustomers=null;customerSelector?.dispose();customerSelector=null;disposeEmployees?.();disposeEmployees=null;
  if(!employee)return renderLogin();
  page=Object.hasOwn(pages,location.hash.slice(1))?location.hash.slice(1):'dashboard';
  document.title=`${pages[page][0]} | EggTrack`;
  root.innerHTML=`<a class="skip" href="#main-content">Skip to content</a><aside class="sidebar"><div class="sidebar-header"><a class="brand" href="#dashboard">EggTrack<small>Golden Nest Poultry Farm</small></a><button class="nav-toggle" type="button" data-action="toggle-nav" aria-expanded="false" aria-controls="navigation-drawer" aria-label="Open navigation">Menu</button></div><div id="navigation-drawer" class="navigation-drawer"><nav aria-label="Main navigation">${Object.entries(pages).filter(([key])=>(key!=='orders'||can('sale'))&&(key!=='customers'||canViewCustomers(employee.position))&&(!['employees','nosql'].includes(key)||canManageEmployees(employee.position))).map(([key,[title]])=>`<a href="#${key}" ${key===page?'aria-current="page"':''}>${icon(key)}${title}</a>`).join('')}</nav><div class="employee"><p>${esc(employee.fname)} ${esc(employee.lname)}</p><small>${esc(employee.position)}</small><button class="text-button" type="button" data-action="sign-out">Sign out</button></div></div></aside><div class="workspace"><header class="topbar"><div><h1 tabindex="-1">${pages[page][0]}</h1><p>${pages[page][1]}</p></div></header><main id="main-content" tabindex="-1">${pageContent()}</main></div>`;
  paintRegions();loadPage();
  const ordersHost=root.querySelector('#orders-page');
  if(ordersHost){
    const epoch=generation;
    disposeOrders=mountOrders(ordersHost,api,async()=>{
      const affected=['inventory','sales','summary'];
      await Promise.all(affected.map(key=>resources[key].promise));
      if(epoch===generation && employee)await Promise.all(affected.map(key=>loadResource(key,true)));
    });
  }
  const customersHost=root.querySelector('#customers-page');
  if(customersHost)disposeCustomers=mountCustomers(customersHost,api,employee.position);
  const nosqlHost=root.querySelector('#nosql-page');if(nosqlHost)disposeNosql=mountNosql(nosqlHost,api);
  const employeesHost=root.querySelector('#employees-page');
  if(employeesHost)disposeEmployees=mountEmployees(employeesHost,api,employee,{
    onAccessDenied:()=>void refreshEmployeePermissions(),
    onSelfChanged:user=>{
      employee={...employee,fname:user.fname,lname:user.lname};
      const label=root.querySelector('.employee p');
      if(label)label.textContent=user.fname+' '+user.lname;
    },
  });
  if(focus)root.querySelector('h1').focus();
}
function renderLogin() {
  document.title='Sign in | EggTrack';
  root.innerHTML=`<main class="login-page"><section class="login-card" aria-labelledby="login-title"><div class="login-brand"><span class="brand">EggTrack</span><p>Golden Nest Poultry Farm</p></div><h1 id="login-title">Sign in</h1><form id="login-form" data-kind="login" novalidate>${input('login','email','Email',{type:'email',attrs:'autocomplete="username" required'})}<div class="field"><label for="login-password">Password</label><div class="password-field"><input id="login-password" name="password" type="password" autocomplete="current-password" required aria-describedby="login-password-error"><button class="password-toggle" type="button" data-action="toggle-password" aria-label="Show password" aria-pressed="false">Show</button></div><p class="field-error" id="login-password-error"></p></div>${statusRegion('login')}${submit('Sign in')}</form><p class="login-footer">Need access? Ask the farm administrator. <a href="/customer.html">Customer sign in</a></p></section></main>`;
  showStatus(root.querySelector('[data-status="login"]'),'error',loginMessage);
  root.querySelector('[name="email"]').focus();
  const form=root.querySelector('#login-form');
  void registrationCapability().then(enabled=>{
    if(enabled&&root.contains(form)&&!registrationActive){const footer=root.querySelector('.login-footer');footer.insertAdjacentHTML('beforeend',' <a href="/register">Create Account</a>');}
  });
}
function enterRegistration(mode='pending',callback=null){
  disposeRegistration?.();disposeCustomers?.();disposeCustomers=null;customerSelector?.dispose();customerSelector=null;disposeEmployees?.();disposeEmployees=null;
  registrationActive=true;generation++;employee=null;editingId=null;details.clear();feedback.clear();
  for(const resource of Object.values(resources))Object.assign(resource,{status:'idle',data:null,error:null,promise:null,version:resource.version+1});
  if(!callback)history.replaceState(null,'',mode==='signup'?'/register':'/register/status');
  document.title='Employee registration | EggTrack';
  disposeRegistration=mountRegistration(root,{auth:supabase?.auth,callback,mode,
    api:createApiClient({getSession:()=>supabase?.auth.getSession()||Promise.resolve({data:{session:null}})}),
    onExit:()=>{disposeRegistration?.();disposeRegistration=null;registrationActive=false;history.replaceState(null,'','/');clearSessionView();},
    onAuthorized:identity=>{disposeRegistration?.();disposeRegistration=null;registrationActive=false;generation++;employee=identity;history.replaceState(null,'','/#dashboard');renderShell(true);}});
}
async function openApplicant(error){
  if(error.status!==403||error.code!=='EMPLOYEE_ACCESS_DENIED'||!await registrationCapability())return false;
  enterRegistration('pending');return true;
}
function clearSessionView(message='') {
  disposeOrders?.();disposeOrders=null;
  disposeNosql?.();disposeNosql=null;
  disposeCustomers?.();disposeCustomers=null;customerSelector?.dispose();customerSelector=null;disposeEmployees?.();disposeEmployees=null;
  generation++;employee=null;editingId=null;salesPage=0;details.clear();feedback.clear();
  for(const resource of Object.values(resources))Object.assign(resource,{status:'idle',data:null,error:null,promise:null,version:resource.version+1});
  loginMessage=message;renderLogin();
}
async function refreshEmployeePermissions() {
  const epoch=generation;
  try {
    const identity=(await api('/users/me')).employee;
    if(epoch!==generation || !employee || canManageEmployees(identity.position))return;
    generation++;employee=identity;editingId=null;salesPage=0;details.clear();feedback.clear();
    for(const resource of Object.values(resources))Object.assign(resource,{status:'idle',data:null,error:null,promise:null,version:resource.version+1});
    renderShell(true);
  }catch(error){
    if(epoch===generation && error.status===403){
      clearSessionView('Your employee access is unavailable. Contact the farm administrator.');
      try{await supabase?.auth.signOut({scope:'local'});}catch{/* Protected data has been cleared. */}
    }
  }
}
async function expireSession() {
  if(signingOut)return;
  signingOut=true;
  clearSessionView('Your session expired. Please sign in again.');
  try {await supabase?.auth.signOut({scope:'local'});}catch{/* Protected UI is already cleared; never expose transport details. */}finally{signingOut=false;}
}
function formData(form) {return Object.fromEntries(new FormData(form));}
function validate(form,focus=true) {
  const errors=validationErrors(form.dataset.kind,formData(form),values('sizes'),values('categories'));
  form.dataset.validated='true';
  for(const input of form.querySelectorAll('[name]')) {
    const error=errors[input.name],message=form.querySelector(`#${CSS.escape(input.id)}-error`);
    input.setAttribute('aria-invalid',error?'true':'false');if(message)message.textContent=error||'';
  }
  if(focus && Object.keys(errors).length)form.querySelector(`[name="${CSS.escape(Object.keys(errors)[0])}"]`)?.focus();
  return Object.keys(errors).length===0;
}
function message(key,kind,text) {feedback.set(key,{kind,message:text});showStatus(root.querySelector(`[data-status="${key}"]`),kind,text);}
function updateCalculations() {
  const production=root.querySelector('#production-form');
  if(production){const data=formData(production);const total=values('sizes').reduce((n,s)=>n+(/^\d+$/.test(data[s.size_id]||'')?Number(data[s.size_id]):0),0);root.querySelector('#production-total').textContent=qty(total);}
  const sale=root.querySelector('#sale-form');
  if(sale){const data=formData(sale),size=values('sizes').find(s=>s.size_id===data.size_id),stock=values('inventory').find(s=>s.size_id===data.size_id);
    root.querySelector('#sale-stock').textContent=resources.inventory.status==='ready'?`${counted(Math.floor((stock?.available_stock||0)/30),'full tray')} available.`:'Availability is checked when you save.';
    root.querySelector('#sale-total').textContent=size && /^\d+$/.test(data.trays||'') && Number(data.trays)<=33333?formatCentavos(toCentavos(size.unit_price)*30n*BigInt(data.trays)):'Check quantity';
  }
}
function closeDrawer(returnFocus=true) {const sidebar=root.querySelector('.sidebar');if(!sidebar?.classList.contains('is-open'))return;sidebar.classList.remove('is-open');const button=root.querySelector('.nav-toggle');button.setAttribute('aria-expanded','false');if(returnFocus)button.focus();}
async function finishEdit(id) {editingId=null;paintRegions('expenseHistory');root.querySelector(`[data-edit-expense="${CSS.escape(id)}"]`)?.focus();}
root.addEventListener('submit',async event=>{
  event.preventDefault();const form=event.target,key=form.dataset.kind;if(!key || pending.has(form.id))return;
  if(!validate(form))return;
  const data=formData(form),button=form.querySelector('[type="submit"]'),epoch=generation;
  if(key==='expense' && isDuplicateExpense(data,values('expenses')) && form.dataset.duplicate!==JSON.stringify(data)){
    form.dataset.duplicate=JSON.stringify(data);message(key,'warning','This looks the same as an existing expense. Save anyway?');button.textContent='Save anyway';return;
  }
  pending.add(form.id);if(key==='sale')customerSelector?.setBusy(true);setBusy(button,true,key==='login'?'Signing in…':'Saving…');message(key,'status','');
  try {
    if(key==='login') {
      if(!supabase)throw new Error('Sign-in is unavailable. Contact the farm administrator.');
      const {error}=await supabase.auth.signInWithPassword({email:data.email.trim(),password:data.password});
      if(error){if(error.code==='invalid_credentials'||error.status===400){form.elements.password.value='';form.elements.password.focus();}throw new Error(signInMessage(error));}
      try {employee=(await api('/users/me')).employee;}
      catch(error){form.elements.password.value='';if(await openApplicant(error))return;if(error.status===403){
        // A SIGNED_OUT event otherwise replaces this form before the denial can be displayed.
        suppressLoginSignOut=true;
        try{const result=await supabase.auth.signOut({scope:'local'});if(result.error)throw result.error;}
        catch{throw new Error('Your employee access could not be confirmed. Contact the farm administrator.');}
        finally{suppressLoginSignOut=false;}
        throw new Error('Your account is not linked to an active employee. Contact the farm administrator.');
      }throw error;}
      form.elements.password.value='';loginMessage='';location.hash='#dashboard';renderShell(true);return;
    }
    let result,text,keys;
    if(key==='expense'){
      result=await api('/expenses',{method:'POST',body:JSON.stringify({expense_date:data.date,category_id:data.category_id,expense_desc:data.description.trim(),amount:data.amount.trim()})});
      text=`Expense saved: ${formatPeso(result.expense.amount)} for ${formatDate(result.expense.expense_date)}.`;keys=['expenses','summary'];
    }else if(key==='edit'){
      // IDs remain opaque strings throughout selection, requests and returned records.
      result=await api('/expenses/'+encodeURIComponent(form.dataset.expenseId),{method:'PATCH',body:JSON.stringify({expense_desc:data.description.trim()})});
      text='Description saved.';keys=['expenses'];
    }else if(key==='production'){
      const lines=values('sizes').map(size=>({size_id:size.size_id,quantity:Number(data[size.size_id])})).filter(line=>line.quantity>0);
      result=await api('/eggs',{method:'POST',body:JSON.stringify({production_date:data.date,lines})});
      text=`Saved: ${qty(result.egg.lines.reduce((sum,line)=>sum+line.quantity,0))} eggs for ${formatDate(result.egg.production_date)}.`;keys=['production','inventory','summary'];
    }else if(key==='sale'){
      const picker=customerSelector;
      if(!picker)throw new Error('Customer selection is still loading. Try again.');
      const customerId=await picker.verify(data.sale_type==='Online');
      if(epoch!==generation || !form.isConnected)return;
      result=await api(data.sale_type==='Online'?'/orders':'/sales',{method:'POST',body:JSON.stringify({sale_date:data.date,sale_type:data.sale_type,...(customerId?{customer_id:customerId}:{}),lines:[{size_id:data.size_id,quantity:Number(data.trays)*30}]})});
      const line=result.sale.lines[0];text=`Sale saved: ${qty(line.quantity/30)} ${line.quantity===30?'tray':'trays'} of ${sizeName(line.size_id)} eggs, ${formatPeso(result.sale.total_amount)}.`;keys=['sales','inventory','summary'];
    }else return;
    if(epoch!==generation || !form.isConnected)return;
    if(key==='sale')customerSelector?.reset();
    if(key!=='edit'){form.reset();form.elements.date.value=data.date;delete form.dataset.validated;delete form.dataset.duplicate;button.dataset.idleLabel=key==='expense'?'Save expense':button.dataset.idleLabel;}
    message(key,'success',text);
    await Promise.all(keys.map(name=>loadResource(name,true)));
    if(key==='edit'){const id=form.dataset.expenseId;await finishEdit(id);message('expense','success',text);}
    if(keys.some(name=>resources[name].status==='error'))message(key==='edit'?'expense':key,'warning',text+' Some records could not refresh. Use Try again before entering it again.');
    updateCalculations();
  }catch(error){if(epoch===generation && form.isConnected){message(key,'error',error.message);if(key==='login')showStatus(root.querySelector('[data-status="login"]'),'error',error.message);}}
  finally{
    pending.delete(form.id);
    if(key==='sale' && epoch===generation)customerSelector?.setBusy(false);
    setBusy(button,false);
    const currentForm=root.querySelector('#'+CSS.escape(form.id));
    if(currentForm && currentForm!==form)setBusy(currentForm.querySelector('[type="submit"]'),false);
  }
});
root.addEventListener('input',event=>{
  const form=event.target.closest('form');if(!form)return;
  if(form.dataset.validated)validate(form,false);
  if(form.dataset.duplicate){delete form.dataset.duplicate;form.querySelector('[type="submit"]').textContent='Save expense';message('expense','status','');}
  updateCalculations();
});
root.addEventListener('change',updateCalculations);
root.addEventListener('click',async event=>{
  if(event.target.closest('.skip')){event.preventDefault();root.querySelector('main').focus();return;}
  if(event.target.closest('nav a'))closeDrawer();
  const button=event.target.closest('button');if(!button)return;
  if(button.dataset.action==='toggle-password'){const input=root.querySelector('#login-password'),show=input.type==='password';input.type=show?'text':'password';button.textContent=show?'Hide':'Show';button.setAttribute('aria-label',show?'Hide password':'Show password');button.setAttribute('aria-pressed',String(show));}
  if(button.dataset.action==='toggle-nav'){const open=root.querySelector('.sidebar').classList.toggle('is-open');button.setAttribute('aria-expanded',String(open));}
  if(button.dataset.action==='sign-out'){
    if(signingOut)return;signingOut=true;setBusy(button,true,'Signing out…');
    try{const {error}=await supabase.auth.signOut({scope:'local'});if(error)throw error;clearSessionView();}
    catch{button.textContent='Sign out failed. Try again.';button.disabled=false;}
    finally{signingOut=false;}
  }
  if(button.dataset.editExpense){editingId=button.dataset.editExpense;feedback.delete('edit');paintRegions('expenseHistory');root.querySelector('.inline-edit input')?.focus();}
  if(button.dataset.cancelEdit && !pending.has('edit-'+button.dataset.cancelEdit))await finishEdit(button.dataset.cancelEdit);
  if(button.dataset.salesPage!==undefined){salesPage=Number(button.dataset.salesPage);paintRegions('salesHistory');await hydrateSales();}
  if(button.dataset.retrySale){details.delete(button.dataset.retrySale);await hydrateSales();}
});
document.addEventListener('click',event=>{if(!event.target.closest('.sidebar'))closeDrawer();});
root.addEventListener('keydown',event=>{if(event.key==='Escape'){const form=event.target.closest('.inline-edit');if(form&&!pending.has(form.id)){event.preventDefault();void finishEdit(form.dataset.expenseId);}else closeDrawer();}});
window.addEventListener('hashchange',()=>{if(!invitationActive&&!registrationActive&&!customerPortalActive){editingId=null;renderShell(true);}});
window.addEventListener('eggtrack:unauthorized',()=>{if(!invitationActive&&!registrationActive&&!customerPortalActive)void expireSession();});
root.innerHTML='<main class="login-page"><p role="status">Checking your session…</p></main>';
if(supabase)supabase.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'&&!invitationActive&&!registrationActive&&!customerPortalActive&&!suppressLoginSignOut)clearSessionView(loginMessage);});
if(customerPortalActive&&supabase)mountCustomerPortal(root,{auth:supabase.auth,api:createApiClient({getSession:()=>supabase.auth.getSession()}),onExit:()=>{customerPortalActive=false;history.replaceState(null,'','/');clearSessionView();}});
else if(registrationActive)enterRegistration(location.pathname==='/register/status'?'pending':'signup',registrationCallback);
else if(supabase){
  if(invitationActive)mountInvitationSetup(root,{auth:supabase.auth,callback:invitationCallback,
    api:createApiClient({getSession:()=>supabase.auth.getSession()}),
    onAccepted:identity=>{invitationActive=false;generation++;employee=identity;history.replaceState(null,'','/#dashboard');renderShell(true);}});
  else (async()=>{try{const {data}=await supabase.auth.getSession();if(data.session){employee=(await api('/users/me')).employee;renderShell();}else renderLogin();}
    catch(error){if(await openApplicant(error))return;if(error.status===403){try{await supabase.auth.signOut({scope:'local'});}catch{}}loginMessage=error.status===403?"Your account doesn't have access to EggTrack. Contact the farm administrator.":error.message;renderLogin();}})();
}else{loginMessage='Sign-in is unavailable. Contact the farm administrator.';renderLogin();}
