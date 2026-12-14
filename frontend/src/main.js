import './style.css';
import './auth.css';
import './staff.css';
import { canViewCustomers, mountCustomers, mountCustomerSelector } from './customers.js';
import { canManageEmployees, mountEmployees } from './employees.js';
import { mountOrders } from './orders.js';
import { mountNosql } from './nosql.js';
import { mountReports } from './reports.js';
import { mountCustomerPortal } from './customer-portal.js';
import { supabase, api, signInMessage, createApiClient } from './api.js';
import { invitationCallback } from './invitation-callback.js';
import { mountInvitationSetup } from './invitation-setup.js';
import { registrationPath, registrationCallback } from './registration-callback.js';
import { mountRegistration, registrationCapability } from './registrations.js';
import { brand } from './config/brand.js';
import { escapeHtml as esc, formatQuantity as qty, formatPeso, formatCentavos, toCentavos, formatDate, todayLocalISO,
  validationErrors, isDuplicateExpense, setBusy, showStatus, renderEmpty, renderError } from './ui.js';
import { badge, brandLogo, button, card, confirmDialog, emptyState, icon, loadBrandFonts, statCard, statusBadge, table as uiTable, toast } from './components.js';
import { authLayout } from './auth-layout.js';
import { availability, TRAY_SIZE } from './store-catalog.js';

const root = document.querySelector('#app');
// Supabase falls back to the Site URL when a redirect URL is not allow-listed. Forward
// recovery links to the recovery page and scrub any other auth result from the address bar.
function strayAuthResult(){
  if(!['/','/index.html'].includes(location.pathname)||!/(?:^#|&)(?:access_token|refresh_token|token_hash|error|error_code)=/.test(location.hash))return '';
  const params=new URLSearchParams(location.hash.slice(1));
  if(params.get('type')==='recovery'||params.has('token_hash')){location.replace('/recovery.html'+location.hash);return null;}
  history.replaceState(null,'','/index.html');
  return params.has('error')||params.has('error_code')?'This email link is invalid or has expired. Sign in, or request a new link.':'Email link received. If you just confirmed your email, sign in to continue (customers use Customer sign in).';
}
const strayAuth=strayAuthResult();
let invitationActive = Boolean(invitationCallback);
let customerPortalActive = window.location.pathname === '/customer-portal';
let registrationActive = registrationPath, disposeRegistration = null;
// [page heading, top bar description, sidebar label, sidebar icon (components.js icon set)]
const pages = {
  dashboard: ['Dashboard', 'Stock and financial totals across all recorded dates.', 'Dashboard', 'grid'],
  production: ['Egg production', 'Record daily egg collection by size.', 'Egg Production', 'egg'],
  inventory: ['Inventory', 'Current available eggs, grouped by size.', 'Inventory', 'box'],
  sales: ['Sales', 'Record tray sales and review completed sales.', 'Sales', 'receipt'],
  expenses: ['Expenses', 'Record farm costs and correct expense descriptions.', 'Expenses', 'wallet'],
  customers: ['Customers', 'Customer records for farm sales.', 'Customers', 'user'],
  employees: ['Employees', 'Manage employee records and employment status.', 'Employees', 'users'],
  orders: ['Customer Orders', 'Review and fulfill online orders.', 'Customer Orders', 'clipboard'],
  reports: ['Reports', 'Printable reports from recorded farm data.', 'Reports', 'chart'],
  nosql: ['NoSQL Database', 'ITCC 33 sample and coursework records.', 'NoSQL Records', 'database'],
};
// Facts about the staff tools for the sign-in brand panel (no marketing claims).
const STAFF_POINTS = [
  'Record daily egg production and track stock by size.',
  'Record sales and expenses, and fulfil customer orders.',
  'Each account opens only the tools its role allows.',
];
loadBrandFonts();
document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#faf8f5');
let employee = null, page = 'dashboard', generation = 0, loginMessage = '', loginKind = 'error', signingOut = false, suppressLoginSignOut = false;
const emptyFilters = () => ({expense:{q:'',category:'',from:'',to:''},production:{from:'',to:''},sales:{q:'',type:'',from:'',to:''}});
// GET /api/sales returns the latest 500 sales (LIMIT 500 in backend/src/final-api.js).
const SALES_LIST_LIMIT = 500;
let editingId = null, salesPage = 0, expenseFilter = emptyFilters().expense, productionFilter = emptyFilters().production, salesFilter = emptyFilters().sales;
let disposeCustomers = null, customerSelector = null;
let disposeEmployees = null;
let disposeNosql = null, disposeOrders = null, disposeReports = null, pendingInvoice = '';
const pending = new Set(), feedback = new Map(), details = new Map();
const resources = Object.fromEntries(Object.entries({
  summary:['/dashboard','summary'], sizes:['/egg-sizes','eggSizes'], production:['/eggs','eggs'],
  inventory:['/inventory','inventory'], sales:['/sales','sales'], expenses:['/expenses','expenses'], categories:['/expense-categories','categories'],
  // Customer orders (Farm Manager / Sales Staff): the top bar's pending count and the dashboard.
  staffOrders:['/staff/orders','orders'],
  // Customer names for the Sales history search. Same read roles as /sales (Manager, Sales Staff, Accountant).
  customers:['/customers','customers'],
}).map(([key,[path,property]]) => [key,{path,property,status:'idle',data:null,error:null,version:0,promise:null,loadedAt:0}]));
const can = kind => ({production:['Farm Manager','Farm Worker'], sale:['Farm Manager','Sales Staff'], sales:['Farm Manager','Sales Staff','Accountant'], expenses:['Farm Manager','Accountant']}[kind] || []).includes(employee?.position);
// Sidebar links follow the backend read permissions: a role never sees a link to a page it cannot
// load. Opening such a page by address still shows the existing "no permission" message.
function canOpen(key) {
  const position = employee?.position;
  if (key === 'orders') return can('sale');
  if (key === 'sales') return can('sales');
  if (key === 'expenses') return can('expenses');
  if (key === 'customers') return canViewCustomers(position);
  if (key === 'employees' || key === 'nosql') return canManageEmployees(position);
  return true;
}
const ordersCount = status => (resources.staffOrders.data || []).filter(order => order.status === status).length;
const values = key => resources[key].data || [];
const sizeName = id => values('sizes').find(row => row.size_id === id)?.size_name || id;
const categoryName = id => values('categories').find(row => row.category_id === id)?.category_name || id;
const region = name => `<div data-region="${name}"></div>`;
const statusRegion = key => `<p class="form-feedback" data-status="${key}" role="status" tabindex="-1"></p>`;
const numeric = text => ({text, numeric:true});
function table(caption, headings, rows, empty = 'No records yet.', foot = '', className = '') {
  if (!rows.length) return renderEmpty(empty);
  return `<div class="table-wrap" role="region" aria-label="${esc(caption)}" tabindex="0"><table${className?` class="${className}"`:''}><caption class="sr-only">${esc(caption)}</caption><thead><tr>${headings.map(h=>`<th scope="col"${h.numeric?' class="numeric"':''}>${esc(h.text || h)}</th>`).join('')}</tr></thead><tbody>${rows.map(row=>`<tr>${row.map((cell,i)=>`<td${headings[i]?.numeric?' class="numeric"':''}>${cell}</td>`).join('')}</tr>`).join('')}</tbody>${foot}</table></div>`;
}
function input(form, name, label, {type='text',value='',attrs='',hint='',prefix=''} = {}) {
  const id = `${form}-${name}`;
  return `<div class="field"><label for="${id}">${label}</label><div class="${prefix?'money-field':'input-wrap'}">${prefix?`<span aria-hidden="true">${prefix}</span>`:''}<input id="${id}" name="${name}" type="${type}" value="${esc(value)}" ${attrs} aria-describedby="${id}-hint ${id}-error"></div><p class="field-hint" id="${id}-hint">${hint}</p><p class="field-error" id="${id}-error"></p></div>`;
}
function select(form,name,label,rows,selectedKey,labelKey) {
  const id=`${form}-${name}`;
  return `<div class="field"><label for="${id}">${label}</label><select id="${id}" name="${name}" aria-describedby="${id}-error">${rows.map(row=>`<option value="${esc(row[selectedKey])}">${esc(row[labelKey])}</option>`).join('')}</select><p class="field-error" id="${id}-error"></p></div>`;
}
// Stock-changing records (production, sales) are always dated today in Asia/Manila on the server.
const dateInput = (form, todayOnly=false) => { const today=todayLocalISO(); return input(form,'date','Date',{type:'date',value:today,attrs:'required'+(todayOnly?` min="${today}" max="${today}" readonly`:''),hint:todayOnly?'Stock changes are recorded for today.':''}); };
const submit = label => `<button class="button primary" type="submit">${label}</button>`;
function counted(count, singular) { return `${qty(count)} ${singular}${count===1?'':'s'}`; }
function historyCount(count, noun, limit=500) { return `<p class="history-count">${counted(count,noun)}${count>=limit?' shown (list limit reached)':''}</p>`; }
// Sales history rows. The Sale Type badge marks online orders that were recorded automatically.
function saleRows(rows) {
  const names=customerNames();
  return rows.map(row=>{
    const d=details.get(row.sale_no);
    const line = key => d?.data?.lines.map(item=>esc(key(item))).join('<br>') || (d?.error?'<span>Unavailable</span>':'<span>Loading…</span>');
    const customer = !row.customer_id ? '<span aria-hidden="true">—</span><span class="sr-only">No customer</span>' : esc(names.get(row.customer_id) || row.customer_id);
    return [esc(formatDate(row.sale_date)),esc(row.sale_no),customer,statusBadge(row.sale_type),line(item=>sizeName(item.size_id)),line(item=>`${qty(Math.floor(item.quantity/30))}${item.quantity%30?' + loose eggs':''}`),line(item=>qty(item.quantity)),esc(formatPeso(row.total_amount)),`<span class="row-actions">${d?.error?`<button class="text-button" data-retry-sale="${esc(row.sale_no)}">Try again</button>`:''}<button class="text-button" type="button" data-invoice="${esc(row.sale_no)}">Invoice<span class="sr-only"> ${esc(row.sale_no)}</span></button></span>`];
  });
}
// History filters (in memory, over the loaded list). An empty filter keeps the original counts.
const dateMatch = (value, {from, to}) => (!from || value >= from) && (!to || value <= to);
function filteredProduction() { return values('production').filter(row => dateMatch(row.production_date, productionFilter)); }
// Customer ID -> name, rebuilt only when the customer list reloads. If the list cannot load,
// the Sales search still matches sale numbers and customer IDs.
let customerIndex = {version:-1, names:new Map()};
function customerNames() {
  const resource = resources.customers;
  if (customerIndex.version !== resource.version) customerIndex = {version:resource.version, names:new Map(values('customers').map(row => [row.customer_id, row.customer_name]))};
  return customerIndex.names;
}
function filteredSales() {
  const {type} = salesFilter, q = salesFilter.q.trim().toLowerCase(), names = customerNames();
  return values('sales').filter(row => (!type || row.sale_type === type) && dateMatch(row.sale_date, salesFilter)
    && (!q || [row.sale_no, row.customer_id, names.get(row.customer_id)].some(text => text?.toLowerCase().includes(q))));
}
const salesFiltered = () => Boolean(salesFilter.q.trim() || salesFilter.type || salesFilter.from || salesFilter.to);
function filterSummary(shown, total, noun) { return `<p class="history-count">${counted(shown,noun)} of ${qty(total)} match the filter</p>`; }
const clearFilterButton = (action, label = 'Clear filter') => `<button class="text-button" type="button" data-action="${action}">${label}</button>`;
// Latest stock per egg size (a size without an inventory snapshot has no stock). The state uses
// the same full-tray thresholds customers see in the shop (store-catalog.js availability()).
function stockRows() {
  const stock = new Map(values('inventory').map(row => [row.size_id, Number(row.available_stock) || 0]));
  return values('sizes').map(size => {
    const eggs = stock.get(size.size_id) || 0, trays = Math.floor(eggs / TRAY_SIZE);
    return { id: size.size_id, name: size.size_name, eggs, trays, state: availability(trays) };
  });
}
const stockTone = { available: 'success', low: 'warning', out: 'danger' };
const attentionIcon = { warning: 'alert', danger: 'error', success: 'check', neutral: 'info' };
function attentionItem({ tone = 'neutral', title, body = '', extra = '', href = '', link = '' }) {
  return `<li class="dash-alert dash-alert--${tone}">${icon(attentionIcon[tone])}<div class="dash-alert__content"><p class="dash-alert__title">${esc(title)}</p>${body ? `<p class="dash-alert__body">${esc(body)}</p>` : ''}${extra}${href ? `<a class="dash-alert__link" href="${esc(href)}">${esc(link)}</a>` : ''}</div></li>`;
}
const views = {
  // Needs attention: open customer orders (order managers only) and sizes at low stock or sold out.
  // Customer orders are a soft dependency: if they fail, the stock items still show.
  attention:{keys:['inventory','sizes'],soft:['staffOrders'],render:()=>{
    const items=[];
    if(can('sale')){
      const orders=resources.staffOrders;
      if(orders.data){
        const pending=ordersCount('Pending'),confirmed=ordersCount('Confirmed');
        items.push(attentionItem({tone:pending?'warning':'success',title:pending?counted(pending,'pending order'):'No pending orders',
          body:pending?'Waiting for the farm to confirm or reject.':'New customer orders appear here.',
          extra:confirmed?`<p class="dash-alert__body">${esc(counted(confirmed,'confirmed order'))} ready to complete.</p>`:'',href:'#orders',link:'Open Customer Orders'}));
      }else if(orders.status==='error')items.push(attentionItem({title:'Customer orders could not be checked',body:orders.error?.message||'',href:'#orders',link:'Open Customer Orders'}));
      else items.push(attentionItem({title:'Checking customer orders…'}));
    }
    const rows=stockRows(),out=rows.filter(row=>row.state.kind==='out'),low=rows.filter(row=>row.state.kind==='low');
    const sizes=list=>`<ul class="dash-alert__sizes">${list.map(row=>`<li>${badge(`${row.name}: ${row.state.label}`,{tone:stockTone[row.state.kind]})}</li>`).join('')}</ul>`;
    if(out.length)items.push(attentionItem({tone:'danger',title:`Sold out: ${counted(out.length,'size')}`,body:'Fewer than 30 eggs left, so customers cannot order these sizes.',extra:sizes(out),href:'#inventory',link:'View inventory'}));
    if(low.length)items.push(attentionItem({tone:'warning',title:`Low stock: ${counted(low.length,'size')}`,body:'Three full trays or fewer left.',extra:sizes(low),href:'#inventory',link:'View inventory'}));
    if(!out.length&&!low.length)items.push(attentionItem({tone:'success',title:rows.length?'All sizes in stock':'No egg sizes yet',body:rows.length?'Every size has at least four full trays.':'Egg sizes appear here once they are set up.'}));
    return `<ul class="dash-attention">${items.join('')}</ul>`;
  }},
  stock:{keys:['summary'],render:()=>{
    const s=resources.summary.data;
    const cards=[
      statCard({label:'Eggs produced',value:qty(s.produced),hint:'All recorded production',tone:'primary'}),
      statCard({label:'Available eggs',value:qty(s.available),hint:'Current stock, all sizes',tone:'info'}),
      statCard({label:'Full trays (30 eggs)',value:qty(s.full_trays),hint:s.loose_eggs!==undefined?`Plus ${counted(Number(s.loose_eggs),'loose egg')}`:''}),
    ];
    if(s.eggs_sold!==undefined)cards.push(statCard({label:'Eggs sold',value:qty(s.eggs_sold),hint:'All recorded sales'}));
    return `<div class="ui-stat-grid">${cards.join('')}</div>`;
  }},
  financial:{keys:['summary'],render:()=>{
    const s=resources.summary.data;
    if(s.revenue===undefined)return '<p class="dash-muted">Financial figures are limited to authorized staff.</p>';
    const net=s.expenses===undefined?null:toCentavos(s.revenue)-toCentavos(s.expenses);
    const item=(label,value,cls='')=>`<div class="dash-finance__item${cls}"><dt>${label}</dt><dd>${esc(value)}</dd></div>`;
    return `<dl class="financial-summary dash-finance">${item('Sales revenue',formatPeso(s.revenue))}${s.expenses!==undefined?item('Operating expenses',formatPeso(s.expenses))+item(`Net result${net<0n?' (loss)':''}`,formatCentavos(net),net<0n?' is-loss':net>0n?' is-profit':''):''}</dl><p class="dash-note">Across all recorded dates.</p>`;
  }},
  recentSales:{keys:['sales'],render:()=>uiTable({caption:'Recent sales',columns:[{label:'Date'},{label:'Sale number'},{label:'Type'},{label:'Amount',numeric:true}],
    rows:values('sales').slice(0,5).map(row=>[esc(formatDate(row.sale_date)),esc(row.sale_no),statusBadge(row.sale_type),esc(formatPeso(row.total_amount))]),
    empty:emptyState({title:'No sales recorded yet'})})},
  recentExpenses:{keys:['expenses'],render:()=>uiTable({caption:'Recent expenses',columns:[{label:'Date'},{label:'Description'},{label:'Amount',numeric:true}],
    rows:values('expenses').slice(0,5).map(row=>[esc(formatDate(row.expense_date)),esc(row.expense_desc),esc(formatPeso(row.amount))]),
    empty:emptyState({title:'No expenses recorded yet'})})},
  stockChart:{keys:['inventory','sizes'],render:()=>{
    const rows=stockRows();
    if(!rows.length)return emptyState({title:'No egg sizes yet'});
    const max=Math.max(...rows.map(row=>row.eggs),1);
    return `<ul class="dash-bars">${rows.map(row=>`<li class="dash-bars__row"><span class="dash-bars__label">${esc(row.name)}</span><span class="dash-bars__track" aria-hidden="true"><span class="dash-bars__fill" style="width:${(row.eggs/max*100).toFixed(1)}%"></span></span><span class="dash-bars__value">${qty(row.eggs)} eggs<span class="dash-bars__trays">${esc(counted(row.trays,'full tray'))}</span></span>${badge(row.state.label,{tone:stockTone[row.state.kind]})}</li>`).join('')}</ul>`;
  }},
  productionForm:{keys:['sizes'],form:true,render:()=>values('sizes').length?`<form id="production-form" data-kind="production" novalidate>${dateInput('production',true)}<div class="quantity-grid">${values('sizes').map(size=>input('production',size.size_id,esc(size.size_name)+' eggs',{type:'number',value:'0',attrs:'min="0" max="1000000" step="1" inputmode="numeric" required'})).join('')}</div><p class="calculation" aria-live="polite">Total eggs: <output id="production-total">0</output></p>${statusRegion('production')}${submit('Save production record')}</form>`:renderEmpty('No egg sizes are available. Ask the farm administrator.')},
  productionFilter:{keys:[],form:true,render:()=>`<form id="production-filter" class="history-filter" role="search" aria-label="Filter production history" novalidate><div class="field"><label for="production-filter-from">From</label><input id="production-filter-from" name="from" type="date"></div><div class="field"><label for="production-filter-to">To</label><input id="production-filter-to" name="to" type="date"></div>${clearFilterButton('clear-production-filter')}</form>`},
  productionHistory:{keys:['production','sizes'],state:()=>productionFilter,render:()=>{
    const all=values('production'),rows=filteredProduction(),filtered=Boolean(productionFilter.from||productionFilter.to);
    return table('Production history',['Date',...values('sizes').map(s=>numeric(s.size_name)),numeric('Total')],rows.map(row=>[esc(formatDate(row.production_date)),...values('sizes').map(size=>qty(row.lines.find(line=>line.size_id===size.size_id)?.quantity||0)),qty(row.lines.reduce((sum,item)=>sum+item.quantity,0))]),filtered?'No production records match these dates.':'No production recorded yet.')
      +(filtered?filterSummary(rows.length,all.length,'production record'):historyCount(all.length,'production record'));
  }},
  // One card per egg size (latest stock), above the detail table. Read-only: no new operations.
  inventoryCards:{keys:['inventory','sizes'],render:()=>{
    const rows=stockRows();
    if(!rows.length)return '';
    return `<section class="inv-section" aria-labelledby="inv-cards-title"><h2 class="staff-subhead" id="inv-cards-title">Stock by size</h2><ul class="inv-cards">${rows.map(row=>`<li class="inv-card inv-card--${row.state.kind}"><div class="inv-card__head"><h3>${esc(row.name)}</h3>${badge(row.state.label,{tone:stockTone[row.state.kind]})}</div><p class="inv-card__value"><strong>${qty(row.eggs)}</strong> available eggs</p><dl class="inv-card__split"><div><dt>Full trays</dt><dd>${qty(row.trays)}</dd></div><div><dt>Loose eggs</dt><dd>${qty(row.eggs%TRAY_SIZE)}</dd></div></dl></li>`).join('')}</ul></section>`;
  }},
  inventory:{keys:['inventory','sizes'],render:()=>{
    const rows=values('inventory'),total=rows.reduce((n,r)=>n+r.available_stock,0),trays=rows.reduce((n,r)=>n+Math.floor(r.available_stock/30),0),loose=rows.reduce((n,r)=>n+r.available_stock%30,0);
    const foot=`<tfoot><tr><th scope="row">Total</th><td class="numeric">${qty(loose)}</td><td class="numeric">${qty(trays)}</td><td class="numeric">${qty(total)}</td></tr></tfoot>`;
    return table('Available inventory',['Egg size',numeric('Loose eggs'),numeric('Full trays'),numeric('Total eggs')],rows.map(r=>[esc(sizeName(r.size_id)),qty(r.available_stock%30),qty(Math.floor(r.available_stock/30)),qty(r.available_stock)]),'No inventory recorded yet.',foot);
  }},
  // The latest inventory record per size as stored (GET /api/inventory). Produced and sold belong to
  // that record's date only; they are not all-time totals. A missing value shows "—", never 0.
  inventoryRecords:{keys:['inventory','sizes'],render:()=>{
    const records=new Map(values('inventory').map(row=>[row.size_id,row]));
    const missing='<span aria-hidden="true">—</span><span class="sr-only">Not recorded</span>';
    const count=value=>value!==null&&value!==''&&Number.isInteger(Number(value))?qty(Number(value)):missing;
    const rows=records.size?values('sizes').map(size=>{const r=records.get(size.size_id);
      return [r?.inventory_date?esc(formatDate(r.inventory_date)):missing,esc(size.size_name),count(r?.starting_stock),count(r?.quantity_produced),count(r?.quantity_sold),count(r?.available_stock)];}):[];
    return table('Latest inventory records',['Date','Egg size',numeric('Starting stock'),numeric('Produced'),numeric('Sold'),numeric('Available stock')],rows,'No inventory recorded yet.','','inventory-records-table');
  }},
  saleForm:{keys:['sizes'],form:true,render:()=>values('sizes').length?`<form id="sale-form" data-kind="sale" novalidate>${dateInput('sale',true)}<div class="field"><label for="sale-type">Sale type</label><select id="sale-type" name="sale_type"><option value="Walk-in">Walk-in</option><option value="Online">Completed online sale</option></select><p class="helper">Online entries record completed sales.</p></div><div data-sale-customer-picker></div>${select('sale','size_id','Egg size',values('sizes'),'size_id','size_name')}<div class="field"><label for="sale-unit">Sell by</label><select id="sale-unit" name="unit"><option value="trays">Full trays (30 eggs)</option><option value="eggs">Single eggs</option></select></div>${input('sale','trays','Trays sold',{type:'number',value:'1',attrs:'min="1" max="33333" step="1" inputmode="numeric" required',hint:'Each tray is 30 eggs. Stock is deducted when you save.'})}<p class="helper" id="sale-stock"></p><p class="calculation" aria-live="polite">Estimated total <output id="sale-total"></output></p>${statusRegion('sale')}${submit('Save sale')}</form>`:renderEmpty('No egg sizes are available. Ask the farm administrator.')},
  // Sales history filters run in the browser over the loaded list (no extra requests per keystroke).
  salesFilter:{keys:[],form:true,render:()=>`<form id="sales-filter" class="history-filter" role="search" aria-label="Filter sales history" novalidate><div class="field"><label for="sales-filter-q">Sale number or customer</label><input id="sales-filter-q" name="q" type="search" maxlength="50" autocomplete="off"></div><div class="field"><label for="sales-filter-type">Sale type</label><select id="sales-filter-type" name="type"><option value="">All</option><option value="Walk-in">Walk-in</option><option value="Online">Online</option></select></div><div class="field"><label for="sales-filter-from">From</label><input id="sales-filter-from" name="from" type="date"></div><div class="field"><label for="sales-filter-to">To</label><input id="sales-filter-to" name="to" type="date"></div>${clearFilterButton('clear-sales-filter','Clear filters')}</form>`},
  // Count and total of the matching sales. Its container is a persistent live region (see pageMarkup).
  salesSummary:{keys:[],soft:['sales','customers'],state:()=>salesFilter,render:()=>{
    if(resources.sales.status!=='ready')return '';
    const all=values('sales'),rows=filteredSales(),capped=all.length>=SALES_LIST_LIMIT;
    let total=0n;for(const row of rows){try{total+=toCentavos(row.total_amount);}catch{/* Skip malformed amounts. */}}
    // At the API limit only the latest sales are loaded, so the count and total say so.
    return `<p class="calculation sales-summary">Showing ${qty(rows.length)} of ${capped?'the latest ':''}${counted(all.length,'sale')}<output>${salesFiltered()?'Filtered total':'Total'} ${esc(formatCentavos(total))}</output></p>`
      +(resources.customers.status==='error'?'<p class="helper">Customer names could not be loaded. Search still matches sale numbers and customer IDs.</p>':'');
  }},
  salesHistory:{keys:['sales','sizes'],soft:['customers'],state:()=>[salesFilter,salesPage,[...details.values()].map(d=>d.version||0)],render:()=>{
    const all=values('sales'),rows=filteredSales(),start=salesPage*10,{from,to}=salesFilter;
    const empty=!all.length?'No sales recorded yet.':from&&to&&from>to?'No sales match these filters. The From date is after the To date.':'No sales match these filters.';
    return table('Sales history',['Date','Sale number','Customer','Type','Egg size',numeric('Trays'),numeric('Eggs'),numeric('Amount'),'Actions'],saleRows(rows.slice(start,start+10)),empty,'','sales-table')
      +(all.length>=SALES_LIST_LIMIT?`<p class="history-count">The list shows the latest ${qty(SALES_LIST_LIMIT)} sales. Older sales are not included in the filters or totals.</p>`:'')
      +(rows.length>10?`<div class="pagination"><button class="button secondary" data-sales-page="${salesPage-1}" ${salesPage===0?'disabled':''}>Previous</button><span>Page ${salesPage+1} of ${Math.ceil(rows.length/10)}</span><button class="button secondary" data-sales-page="${salesPage+1}" ${(start+10)>=rows.length?'disabled':''}>Next</button></div>`:'');
  }},
  expenseForm:{keys:['categories'],form:true,render:()=>values('categories').length?`<form id="expense-form" data-kind="expense" novalidate>${dateInput('expense')}${select('expense','category_id','Category',values('categories'),'category_id','category_name')}${input('expense','description','Description',{attrs:'maxlength="100" required',hint:'Up to 100 characters.'})}${input('expense','amount','Amount',{type:'text',prefix:'₱',attrs:'inputmode="decimal" required',hint:'Positive amount, up to two decimal places.'})}${statusRegion('expense')}${submit('Save expense')}</form>`:renderEmpty('No expense categories are available. Ask the farm administrator.')},
  expenseFilter:{keys:['categories'],form:true,render:()=>`<form id="expense-filter" class="expense-filter history-filter" role="search" aria-label="Filter expenses" novalidate><div class="field"><label for="expense-filter-q">Search description</label><input id="expense-filter-q" name="q" type="search" maxlength="100"></div><div class="field"><label for="expense-filter-category">Category</label><select id="expense-filter-category" name="category"><option value="">All categories</option>${values('categories').map(c=>`<option value="${esc(c.category_id)}">${esc(c.category_name)}</option>`).join('')}</select></div><div class="field"><label for="expense-filter-from">From</label><input id="expense-filter-from" name="from" type="date"></div><div class="field"><label for="expense-filter-to">To</label><input id="expense-filter-to" name="to" type="date"></div><button class="text-button" type="button" data-action="clear-expense-filter">Clear filter</button></form>`},
  expenseHistory:{keys:['expenses','categories'],state:()=>expenseFilter,render:()=>{
    const all=values('expenses'),{category,from,to}=expenseFilter,q=expenseFilter.q.trim().toLowerCase();
    const rows=all.filter(row=>(!category||row.category_id===category)&&(!from||row.expense_date>=from)&&(!to||row.expense_date<=to)&&(!q||row.expense_desc.toLowerCase().includes(q)));
    const filtered=Boolean(category||from||to||q);
    let total=0n;for(const row of rows){try{total+=toCentavos(row.amount);}catch{/* Skip malformed amounts. */}}
    const summary=`<p class="calculation" aria-live="polite">${filtered?`${counted(rows.length,'expense')} of ${qty(all.length)} match the filter`:`${counted(rows.length,'expense')} loaded`}<output>Total ${esc(formatCentavos(total))}</output></p>`;
    const manager=employee?.position==='Farm Manager';
    return summary+table('Expense history',['Date','Category','Description',numeric('Amount'),'Action'],rows.map(row=>[
      esc(formatDate(row.expense_date)),esc(categoryName(row.category_id)),editingId===row.expense_id?
        `<form id="edit-${esc(row.expense_id)}" class="inline-edit" data-kind="edit" data-expense-id="${esc(row.expense_id)}" novalidate>${input('edit', 'description','Description',{value:row.expense_desc,attrs:'maxlength="100" required'})}${statusRegion('edit')}<div class="inline-actions">${submit('Save')}<button class="button secondary" type="button" data-cancel-edit="${esc(row.expense_id)}">Cancel</button></div></form>`:esc(row.expense_desc),
      esc(formatPeso(row.amount)),editingId===row.expense_id?'':`<div class="row-actions"><button class="text-button" data-edit-expense="${esc(row.expense_id)}">Edit description<span class="sr-only"> for ${esc(row.expense_id)}</span></button>${manager?`<button class="text-button danger-text" data-delete-expense="${esc(row.expense_id)}">Delete<span class="sr-only"> ${esc(row.expense_id)}</span></button>`:''}</div>`,
    ]),filtered?'No expenses match this filter.':'No expenses recorded yet.')+historyCount(all.length,'expense');
  }},
};
function panel(title,content,extra='') { return `<section class="panel ${extra}"><h2>${title}</h2>${content}</section>`; }
function pageContent() {
  if(page==='reports')return '<div id="reports-page"></div>';
  if(page==='orders')return can('sale')?'<div id="orders-page"></div>':panel('Customer Orders',renderEmpty('Sales Staff or Farm Manager access is required.'));
  if(page==='nosql')return canManageEmployees(employee.position)?'<div id="nosql-page"></div>':panel('NoSQL Database',renderEmpty('Farm Manager access is required.'));
  if(page==='employees')return canManageEmployees(employee.position)?'<div id="employees-page"></div>':panel('Employees',renderEmpty('Employee administration is limited to Farm Managers.'));
  if(page==='customers')return canViewCustomers(employee.position)?'<div id="customers-page"></div>':panel('Customers',renderEmpty("Your account doesn't have permission to view customers."));
  if(page==='dashboard'){
    const viewAll=(href,what)=>`<a class="dash-viewall" href="${href}">View all<span class="ui-sr-only"> ${what}</span></a>`;
    const recent=[can('sales')?card({title:'Recent sales',actions:viewAll('#sales','sales'),body:region('recentSales')}):'',
      can('expenses')?`<div class="dash-expenses">${card({title:'Recent expenses',actions:viewAll('#expenses','expenses'),body:region('recentExpenses')})}</div>`:''].join('');
    return `<div class="dash"><section class="dash-section" aria-labelledby="dash-attention-title"><h2 class="dash-section__title" id="dash-attention-title">Needs attention</h2>${region('attention')}</section>`
      +`<section class="dash-section" aria-labelledby="dash-stock-title"><h2 class="dash-section__title" id="dash-stock-title">Stock and production</h2>${region('stock')}</section>`
      +card({title:'Financial summary',body:region('financial')})
      +(recent?`<div class="dash-grid">${recent}</div>`:'')
      +card({title:'Stock by size',subtitle:'Available eggs per size, from the latest inventory record.',actions:viewAll('#inventory','inventory'),body:region('stockChart')})+'</div>';
  }
  // Each module page: form card (when the role may record), then the history with its filters.
  if(page==='production')return `<div class="work-grid${can('production')?'':' single-column'}">${can('production')?panel('Record production',region('productionForm'),'form-panel'):''}${panel('Production history',region('productionFilter')+region('productionHistory'))}</div>`;
  if(page==='inventory')return `${region('inventoryCards')}${panel('Stock detail',`<p class="helper">1 tray = 30 eggs. Full trays and loose eggs show how available stock divides into groups of 30.</p>${region('inventory')}<p class="helper">Packing eggs into trays isn't available in this version.</p>`)}`
    +panel('Latest inventory records',`<p class="helper">The most recent inventory record for each egg size. Produced and Sold are the quantities recorded on that date, not all-time totals.</p><p class="calculation">Available Stock = Starting Stock + Produced − Sold</p>${region('inventoryRecords')}`);
  if(page==='sales')return can('sales')?`<div class="work-grid${can('sale')?'':' single-column'}">${can('sale')?panel('Record a sale',region('saleForm'),'form-panel'):''}${panel('Sales history',region('salesFilter')+'<div data-region="salesSummary" aria-live="polite" aria-atomic="true"></div>'+region('salesHistory'))}</div>`:panel('Sales',renderEmpty("Your account doesn't have permission to view sales."));
  return can('expenses')?`<div class="work-grid">${panel('Add expense',region('expenseForm'),'form-panel')}${panel('Expense history',region('expenseFilter')+region('expenseHistory'))}</div>`:panel('Expenses',renderEmpty("Your account doesn't have permission to view expenses."));
}
function paintRegions(forceName) {
  if(!employee)return;
  for(const container of root.querySelectorAll('[data-region]')) {
    const name=container.dataset.region,view=views[name];
    if(!view)continue;
    if(view.form && container.querySelector('form'))continue;
    if(name==='expenseHistory' && container.querySelector('.inline-edit') && forceName!==name)continue;
    const signature=[...view.keys,...(view.soft||[])].map(key=>resources[key].version).join(':')+(view.state?':'+JSON.stringify(view.state()):'');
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
  paintPending();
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
    try {const response=await api(resource.path);if(epoch===generation){resource.data=response[resource.property];resource.status='ready';resource.loadedAt=Date.now();}}
    catch(error){if(epoch===generation){resource.error=error;resource.status='error';}}
    finally{if(epoch===generation){resource.promise=null;resource.version++;paintRegions();}}
  })();
  await resource.promise;
  if(key==='sales' && employee && page==='sales')await hydrateSales();
}
async function hydrateSales() {
  if(page!=='sales'||resources.sales.status!=='ready')return;
  const epoch=generation;
  const needed=filteredSales().slice(salesPage*10,salesPage*10+10).filter(row=>!details.has(row.sale_no));
  // Bounded detail reads keep the existing list response and avoid a 500-request burst.
  for(let start=0;start<needed.length;start+=3)await Promise.all(needed.slice(start,start+3).map(async row=>{
    const entry={data:null,error:null,version:0};details.set(row.sale_no,entry);
    try{entry.data=(await api('/sales/'+encodeURIComponent(row.sale_no))).sale;}catch(error){entry.error=error;}
    if(epoch===generation){entry.version++;paintRegions();}
  }));
}
// Top bar link to Customer Orders with the number of Pending orders (Farm Manager / Sales Staff).
// Hidden until the count is known; hidden again if the orders cannot be loaded.
function paintPending() {
  const link=root.querySelector('[data-pending-orders]');
  if(!link)return;
  const orders=resources.staffOrders;
  if(!orders.data){link.hidden=true;return;}
  const count=ordersCount('Pending');
  if(link.dataset.count!==String(count)){
    link.dataset.count=String(count);
    link.innerHTML=`${icon('clipboard')}<span>Pending orders</span><span class="staff-pending__count${count?' has-pending':''}">${qty(count)}</span>`;
  }
  link.hidden=false;
}
// Refreshed on navigation at most every 30 seconds; the Customer Orders page keeps it current itself.
function loadPendingOrders() {
  if(!can('sale')||page==='orders')return;
  const orders=resources.staffOrders;
  void loadResource('staffOrders',orders.status==='ready'&&Date.now()-orders.loadedAt>30000);
}
function loadPage() {
  loadPendingOrders();
  const keys={dashboard:['summary','sizes','inventory',...(can('sales')?['sales']:[]),...(can('expenses')?['expenses']:[])],production:['sizes','production'],inventory:['sizes','inventory'],sales:can('sales')?['sizes','inventory','sales','customers']:[],expenses:can('expenses')?['categories','expenses']:[],customers:[],employees:[],nosql:[],orders:[],reports:[]}[page];
  // Customer names refresh when the Sales page opens if older than 30 seconds (new customers show by name).
  void Promise.all(keys.map(key=>loadResource(key,key==='customers'&&resources.customers.status==='ready'&&Date.now()-resources.customers.loadedAt>30000))).then(()=>page==='sales'?hydrateSales():null);
}
function renderShell(focus=false) {
  disposeOrders?.();disposeOrders=null;
  disposeReports?.();disposeReports=null;
  disposeNosql?.();disposeNosql=null;
  disposeCustomers?.();disposeCustomers=null;customerSelector?.dispose();customerSelector=null;disposeEmployees?.();disposeEmployees=null;
  if(!employee)return renderLogin();
  page=Object.hasOwn(pages,location.hash.slice(1))?location.hash.slice(1):'dashboard';
  ({expense:expenseFilter,production:productionFilter,sales:salesFilter}=emptyFilters());
  document.title=`${pages[page][0]} | EggTrack`;
  const links=Object.entries(pages).filter(([key])=>canOpen(key)).map(([key,[,,label,iconName]])=>
    `<li><a href="#${key}"${key===page?' aria-current="page"':''}>${icon(iconName)}<span>${esc(label)}</span></a></li>`).join('');
  // One <nav> only (the sidebar). Below ~900px the sidebar is a drawer opened from the top bar.
  root.innerHTML=`<div class="ui-base ui-base--staff staff"><a class="skip" href="#main-content">Skip to content</a>`
    +`<aside class="staff-sidebar" id="staff-sidebar" aria-label="${esc(brand.appName)} menu"><div class="staff-sidebar__head"><a class="staff-brand" href="#dashboard">${brandLogo({size:'sm'})}<span class="staff-brand__app">${esc(brand.appName)}</span></a><button class="staff-drawer-close" type="button" data-action="close-nav" aria-label="Close menu">${icon('x')}</button></div>`
    +`<nav class="staff-nav" aria-label="Main navigation"><ul>${links}</ul></nav>`
    +`<div class="employee staff-profile"><p class="staff-profile__name">${esc(employee.fname)} ${esc(employee.lname)}</p>${badge(employee.position,{tone:'primary',dot:false})}<button class="ui-btn ui-btn--secondary ui-btn--sm staff-profile__signout" type="button" data-action="sign-out">${icon('logOut')}<span>Sign out</span></button></div></aside>`
    +`<div class="staff-backdrop" aria-hidden="true"></div>`
    +`<div class="staff-workspace"><header class="staff-topbar"><button class="staff-menu-btn" type="button" data-action="toggle-nav" aria-expanded="false" aria-controls="staff-sidebar">${icon('menu')}<span>Menu</span></button><div class="staff-topbar__titles"><h1 tabindex="-1">${pages[page][0]}</h1><p>${pages[page][1]}</p></div>${can('sale')?'<a class="staff-pending" href="#orders" data-pending-orders hidden></a>':''}</header>`
    +`<main id="main-content" class="staff-main" tabindex="-1">${pageContent()}</main></div></div>`;
  paintRegions();loadPage();
  const ordersHost=root.querySelector('#orders-page');
  if(ordersHost){
    const epoch=generation;
    // The orders page loads the order list itself: reuse that response for the top bar count.
    const ordersApi=async(path,options)=>{
      const result=await api(path,options);
      if(path==='/staff/orders'&&!options&&Array.isArray(result?.orders)&&epoch===generation){
        Object.assign(resources.staffOrders,{data:result.orders,status:'ready',error:null,loadedAt:Date.now()});
        resources.staffOrders.version++;paintPending();
      }
      return result;
    };
    disposeOrders=mountOrders(ordersHost,ordersApi,async()=>{
      const affected=['inventory','sales','summary'];
      await Promise.all(affected.map(key=>resources[key].promise));
      if(epoch===generation && employee)await Promise.all(affected.map(key=>loadResource(key,true)));
    });
  }
  const customersHost=root.querySelector('#customers-page');
  if(customersHost)disposeCustomers=mountCustomers(customersHost,api,employee.position);
  const nosqlHost=root.querySelector('#nosql-page');if(nosqlHost)disposeNosql=mountNosql(nosqlHost,api);
  const reportsHost=root.querySelector('#reports-page');
  if(reportsHost){
    // Reports reuse the cached staff resources; a failed load is thrown to the report's own error state.
    const data=async key=>{await loadResource(key);const resource=resources[key];if(resource.status==='error')throw resource.error;return resource.data||[];};
    disposeReports=mountReports(reportsHost,{api,data,canSales:can('sales'),canExpenses:can('expenses'),invoice:pendingInvoice});
  }
  pendingInvoice='';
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
  document.title='Staff sign in | EggTrack';
  // Same field ids, messages and approval flow as before; no role is chosen here.
  const email=`<div class="ui-field"><label class="ui-label" for="login-email">Email</label><input class="ui-input" id="login-email" name="email" type="email" autocomplete="username" maxlength="254" required aria-describedby="login-email-error"><p class="ui-error" id="login-email-error"></p></div>`;
  const password=`<div class="ui-field"><label class="ui-label" for="login-password">Password</label><div class="ui-password"><input class="ui-input" id="login-password" name="password" type="password" autocomplete="current-password" required aria-describedby="login-password-error"><button class="ui-password__toggle" type="button" data-ui-password-toggle aria-controls="login-password" aria-pressed="false">Show<span class="ui-sr-only"> password</span></button></div><p class="ui-error" id="login-password-error"></p></div>`;
  root.innerHTML=`<div class="staff-login">${authLayout({
    title:'EggTrack Staff Portal',titleId:'login-title',
    lead:'Manage farm production, inventory, sales and daily operations.',
    tagline:`Staff tools for ${brand.name}.`,points:STAFF_POINTS,
    back:{href:'/signin.html',label:'Back to account selection'},
    body:`<h2 class="staff-login__title">Sign in</h2>${statusRegion('login')}<form id="login-form" class="auth-form" data-kind="login" novalidate>${email}${password}${button({label:'Sign in',type:'submit',block:true})}</form><p class="auth__row"><a href="/recovery.html?for=staff">Forgot password?</a></p>`,
    footer:`<p data-access-note>Need access? Ask the Farm Manager.</p><p>Buying eggs? <a href="/customer.html">Customer sign in</a></p>`,
  })}</div>`;
  showStatus(root.querySelector('[data-status="login"]'),loginKind,loginMessage);
  loginKind='error';
  root.querySelector('[name="email"]').focus();
  const form=root.querySelector('#login-form');
  void registrationCapability().then(enabled=>{
    const note=root.querySelector('[data-access-note]');
    if(enabled&&note&&root.contains(form)&&!registrationActive)note.innerHTML='New employee? Register as an employee: <a href="/register">Create Account</a>. The Farm Manager approves your access and role.';
  });
}
async function isCustomerAccount(){try{await api('/customer/me');return true;}catch{return false;}}
// Returns a sign-in message, '' when the error is not an access denial, or null when
// the applicant registration view has taken over.
async function accessDenial(error){
  if(error.status!==403)return '';
  if(error.code==='EMPLOYEE_INACTIVE')return 'Your employee account is inactive. Contact the Farm Manager.';
  if(error.code==='EMPLOYEE_ACCESS_DENIED'&&await isCustomerAccount())return 'This is a customer account. Use Customer sign in instead. Employees need a separate email from customer accounts.';
  if(await openApplicant(error))return null;
  return 'Your account is not linked to an active employee yet. Ask the Farm Manager to approve your access.';
}
function enterRegistration(mode='pending',callback=null){
  disposeRegistration?.();disposeCustomers?.();disposeCustomers=null;customerSelector?.dispose();customerSelector=null;disposeEmployees?.();disposeEmployees=null;
  registrationActive=true;generation++;employee=null;editingId=null;details.clear();feedback.clear();
  for(const resource of Object.values(resources))Object.assign(resource,{status:'idle',data:null,error:null,promise:null,version:resource.version+1});
  if(!callback)history.replaceState(null,'',mode==='signup'?'/register':'/register/status');
  document.title='Employee registration | EggTrack';
  disposeRegistration=mountRegistration(root,{auth:supabase?.auth,callback,mode,
    api:createApiClient({getSession:()=>supabase?.auth.getSession()||Promise.resolve({data:{session:null}})}),
    onExit:()=>{disposeRegistration?.();disposeRegistration=null;registrationActive=false;history.replaceState(null,'','/index.html');clearSessionView();},
    onAuthorized:identity=>{disposeRegistration?.();disposeRegistration=null;registrationActive=false;generation++;employee=identity;history.replaceState(null,'','/index.html#dashboard');renderShell(true);}});
}
async function openApplicant(error){
  if(error.status!==403||error.code!=='EMPLOYEE_ACCESS_DENIED'||!await registrationCapability())return false;
  enterRegistration('pending');return true;
}
function clearSessionView(message='') {
  disposeOrders?.();disposeOrders=null;
  disposeReports?.();disposeReports=null;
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
  const data=formData(form),errors=validationErrors(form.dataset.kind,data,values('sizes'),values('categories'));
  if(form.dataset.kind==='sale'&&data.unit==='eggs'){delete errors.trays;if(!/^\d+$/.test(data.trays||'')||Number(data.trays)<1||Number(data.trays)>1000000)errors.trays='Enter a whole number from 1 to 1,000,000 eggs.';}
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
    const eggsMode=data.unit==='eggs',limit=eggsMode?1000000:33333,available=stock?.available_stock||0,quantity=sale.elements.trays;
    sale.querySelector('label[for="sale-trays"]').textContent=eggsMode?'Eggs sold':'Trays sold';
    sale.querySelector('#sale-trays-hint').textContent=eggsMode?'Single eggs, for sales that are not full trays. Stock is deducted when you save.':'Each tray is 30 eggs. Stock is deducted when you save.';
    quantity.max=String(limit);
    root.querySelector('#sale-stock').textContent=resources.inventory.status==='ready'?(eggsMode?`${counted(available,'egg')} available.`:`${counted(Math.floor(available/30),'full tray')} available.`):'Availability is checked when you save.';
    root.querySelector('#sale-total').textContent=size && /^\d+$/.test(data.trays||'') && Number(data.trays)<=limit?formatCentavos(toCentavos(size.unit_price)*(eggsMode?1n:30n)*BigInt(data.trays)):'Check quantity';
  }
}
// Drawer (below ~900px): the page behind is inert while it is open; Escape, the backdrop, the
// close button and choosing a page close it, and focus returns to the Menu button.
const drawerQuery=window.matchMedia('(max-width: 900px)');
function setDrawer(open,returnFocus=true) {
  const sidebar=root.querySelector('.staff-sidebar'),toggle=root.querySelector('.staff-menu-btn'),workspace=root.querySelector('.staff-workspace');
  if(!sidebar||!toggle||sidebar.classList.contains('is-open')===open)return;
  sidebar.classList.toggle('is-open',open);
  toggle.setAttribute('aria-expanded',String(open));
  if(workspace)workspace.inert=open;
  if(open)(sidebar.querySelector('nav a[aria-current="page"]')||sidebar.querySelector('nav a'))?.focus();
  else if(returnFocus)toggle.focus();
}
function closeDrawer(returnFocus=true) {setDrawer(false,returnFocus);}
drawerQuery.addEventListener('change',()=>closeDrawer(false));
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
      catch(error){form.elements.password.value='';const denial=await accessDenial(error);if(denial===null)return;if(denial){
        // A SIGNED_OUT event otherwise replaces this form before the denial can be displayed.
        suppressLoginSignOut=true;
        try{const result=await supabase.auth.signOut({scope:'local'});if(result.error)throw result.error;}
        catch{throw new Error('Your employee access could not be confirmed. Contact the farm administrator.');}
        finally{suppressLoginSignOut=false;}
        throw new Error(denial);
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
      result=await api(data.sale_type==='Online'?'/orders':'/sales',{method:'POST',body:JSON.stringify({sale_date:data.date,sale_type:data.sale_type,...(customerId?{customer_id:customerId}:{}),lines:[{size_id:data.size_id,quantity:data.unit==='eggs'?Number(data.trays):Number(data.trays)*30}]})});
      const line=result.sale.lines[0],amount=line.quantity%30?counted(line.quantity,'egg'):`${qty(line.quantity/30)} ${line.quantity===30?'tray':'trays'}`;
      text=`Sale saved: ${amount} of ${sizeName(line.size_id)} eggs, ${formatPeso(result.sale.total_amount)}.`;keys=['sales','inventory','summary'];
    }else return;
    if(epoch!==generation || !form.isConnected)return;
    if(key==='sale')customerSelector?.reset();
    if(key!=='edit'){form.reset();form.elements.date.value=data.date;delete form.dataset.validated;delete form.dataset.duplicate;button.dataset.idleLabel=key==='expense'?'Save expense':button.dataset.idleLabel;}
    message(key,'status','');toast(text);
    await Promise.all(keys.map(name=>loadResource(name,true)));
    if(key==='edit'){const id=form.dataset.expenseId;await finishEdit(id);}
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
  if(form.id==='expense-filter'){const data=formData(form);expenseFilter={q:data.q||'',category:data.category||'',from:data.from||'',to:data.to||''};paintRegions('expenseHistory');return;}
  if(form.id==='production-filter'){const data=formData(form);productionFilter={from:data.from||'',to:data.to||''};paintRegions('productionHistory');return;}
  if(form.id==='sales-filter'){const data=formData(form);salesFilter={q:data.q||'',type:data.type||'',from:data.from||'',to:data.to||''};salesPage=0;paintRegions('salesHistory');void hydrateSales();return;}
  if(form.dataset.validated)validate(form,false);
  if(form.dataset.duplicate){delete form.dataset.duplicate;form.querySelector('[type="submit"]').textContent='Save expense';message('expense','status','');}
  updateCalculations();
});
root.addEventListener('change',updateCalculations);
root.addEventListener('click',async event=>{
  if(event.target.closest('.skip')){event.preventDefault();root.querySelector('main').focus();return;}
  if(event.target.closest('.staff-nav a'))closeDrawer();
  if(event.target.closest('.staff-backdrop')){closeDrawer();return;}
  const button=event.target.closest('button');if(!button)return;
  if(button.dataset.action==='toggle-nav')setDrawer(!root.querySelector('.staff-sidebar')?.classList.contains('is-open'));
  if(button.dataset.action==='close-nav')closeDrawer();
  if(button.dataset.action==='sign-out'){
    if(signingOut)return;signingOut=true;setBusy(button,true,'Signing out…');
    try{const {error}=await supabase.auth.signOut({scope:'local'});if(error)throw error;clearSessionView();}
    catch{button.textContent='Sign out failed. Try again.';button.disabled=false;}
    finally{signingOut=false;}
  }
  if(button.dataset.action==='clear-expense-filter'){root.querySelector('#expense-filter')?.reset();expenseFilter=emptyFilters().expense;paintRegions('expenseHistory');}
  if(button.dataset.action==='clear-production-filter'){root.querySelector('#production-filter')?.reset();productionFilter=emptyFilters().production;paintRegions('productionHistory');}
  if(button.dataset.action==='clear-sales-filter'){root.querySelector('#sales-filter')?.reset();salesFilter=emptyFilters().sales;salesPage=0;paintRegions('salesHistory');void hydrateSales();}
  if(button.dataset.deleteExpense){
    const id=button.dataset.deleteExpense,row=values('expenses').find(r=>r.expense_id===id);
    if(pending.has('delete-'+id))return;
    const confirmed=await confirmDialog({title:`Delete expense ${id}?`,message:[...(row?[`${row.expense_desc}, ${formatPeso(row.amount)}.`]:[]),'This cannot be undone.'],confirmLabel:'Delete expense',tone:'danger'});
    if(!confirmed||pending.has('delete-'+id))return;
    pending.add('delete-'+id);button.disabled=true;button.textContent='Deleting…';
    try{await api('/expenses/'+encodeURIComponent(id),{method:'DELETE'});message('expense','status','');toast(`Expense ${id} deleted.`);await Promise.all(['expenses','summary'].map(name=>loadResource(name,true)));}
    catch(error){message('expense','error',error.message);if(button.isConnected){button.disabled=false;button.textContent='Delete';}}
    finally{pending.delete('delete-'+id);}
  }
  if(button.dataset.editExpense){editingId=button.dataset.editExpense;feedback.delete('edit');paintRegions('expenseHistory');root.querySelector('.inline-edit input')?.focus();}
  if(button.dataset.cancelEdit && !pending.has('edit-'+button.dataset.cancelEdit))await finishEdit(button.dataset.cancelEdit);
  if(button.dataset.salesPage!==undefined){salesPage=Number(button.dataset.salesPage);paintRegions('salesHistory');await hydrateSales();}
  if(button.dataset.retrySale){details.delete(button.dataset.retrySale);await hydrateSales();}
  if(button.dataset.invoice){pendingInvoice=button.dataset.invoice;location.hash='#reports';}
});
document.addEventListener('click',event=>{if(!event.target.closest('.staff-sidebar, [data-action="toggle-nav"]'))closeDrawer();});
root.addEventListener('keydown',event=>{if(event.key==='Escape'){const form=event.target.closest('.inline-edit');if(form&&!pending.has(form.id)){event.preventDefault();void finishEdit(form.dataset.expenseId);}else closeDrawer();}});
window.addEventListener('hashchange',()=>{if(!invitationActive&&!registrationActive&&!customerPortalActive){editingId=null;renderShell(true);}});
window.addEventListener('eggtrack:unauthorized',()=>{if(!invitationActive&&!registrationActive&&!customerPortalActive)void expireSession();});
root.innerHTML='<main class="ui-base ui-base--staff staff-loading"><p role="status">Checking your session…</p></main>';
if(strayAuth){loginMessage=strayAuth;loginKind=strayAuth.startsWith('Email link received')?'status':'error';}
if(supabase)supabase.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'&&!invitationActive&&!registrationActive&&!customerPortalActive&&!suppressLoginSignOut)clearSessionView(loginMessage);});
if(strayAuth===null){/* Forwarding a recovery link to the recovery page. */}
else if(customerPortalActive&&supabase)mountCustomerPortal(root,{auth:supabase.auth,api:createApiClient({getSession:()=>supabase.auth.getSession()}),onExit:()=>{customerPortalActive=false;history.replaceState(null,'','/index.html');clearSessionView();}});
else if(registrationActive)enterRegistration(location.pathname==='/register/status'?'pending':'signup',registrationCallback);
else if(supabase){
  if(invitationActive)mountInvitationSetup(root,{auth:supabase.auth,callback:invitationCallback,
    api:createApiClient({getSession:()=>supabase.auth.getSession()}),
    onAccepted:identity=>{invitationActive=false;generation++;employee=identity;history.replaceState(null,'','/index.html#dashboard');renderShell(true);}});
  else (async()=>{try{const {data}=await supabase.auth.getSession();if(data.session){employee=(await api('/users/me')).employee;loginMessage='';renderShell();}else renderLogin();}
    catch(error){const denial=await accessDenial(error);if(denial===null)return;if(denial){suppressLoginSignOut=true;try{await supabase.auth.signOut({scope:'local'});}catch{/* Protected UI is not shown. */}finally{suppressLoginSignOut=false;}}loginMessage=denial||error.message;renderLogin();}})();
}else{loginMessage='Sign-in is unavailable. Contact the farm administrator.';renderLogin();}
