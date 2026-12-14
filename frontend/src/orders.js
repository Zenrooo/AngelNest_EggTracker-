import { escapeHtml as esc, formatPeso, formatDate, showStatus } from './ui.js';
import { alert, button, confirmDialog, emptyState, icon, skeleton, statusBadge, toast } from './components.js';

// Filter tabs: [key, label, test]. "Needs action" (Pending + Confirmed) stays the default view.
const filters = [
  ['open', 'Needs action', order => order.status === 'Pending' || order.status === 'Confirmed'],
  ['Pending', 'Pending', order => order.status === 'Pending'],
  ['Confirmed', 'Confirmed', order => order.status === 'Confirmed'],
  ['Completed', 'Completed', order => order.status === 'Completed'],
  ['Rejected', 'Rejected', order => order.status === 'Rejected'],
  ['all', 'All', () => true],
];
const done = {Confirmed:'confirmed', Rejected:'rejected', Completed:'completed — the sale was recorded and stock was deducted'};
// Confirmation dialog text per action. The status change itself is the same API call as before.
const questions = {
  Confirmed: (id, order) => ({ title: `Confirm order ${id}?`, message: [`${order ? `Order from ${order.customer_name}. ` : ''}Stock is not deducted until you complete it.`], confirmLabel: 'Confirm order' }),
  Rejected: id => ({ title: `Reject order ${id}?`, message: ['This decision is final. The customer sees the order as rejected.'], confirmLabel: 'Reject order', tone: 'danger' }),
  Completed: (id, order) => ({ title: `Complete order ${id}?`, message: [`This records a ${order ? formatPeso(order.total_amount) : ''} sale and deducts the eggs from inventory.`], confirmLabel: 'Complete order' }),
};
const plural = (count, word) => `${count} ${word}${count === 1 ? '' : 's'}`;

// confirm(options) resolves true to continue; it defaults to the shared confirmation dialog.
export function mountOrders(host, api, onCompleted, {confirm = options => confirmDialog(options)} = {}) {
  let disposed=false,rows=[],filter='open',busyOrder=null,notice=null;
  const say=(kind,message)=>{notice=message?{kind,message}:null;showStatus(host.querySelector('[data-order-message]'),kind,message||'');};
  const actions=order=>{
    const lock=Boolean(busyOrder),id={'data-order-id':order.order_id};
    if(order.status==='Pending')return button({label:'Confirm',attrs:{...id,'data-order-status':'Confirmed'},disabled:lock})+button({label:'Reject',variant:'secondary',attrs:{...id,'data-order-status':'Rejected'},disabled:lock});
    if(order.status==='Confirmed')return button({label:'Complete order',attrs:{...id,'data-order-status':'Completed'},disabled:lock})+button({label:'Reject',variant:'secondary',attrs:{...id,'data-order-status':'Rejected'},disabled:lock});
    return '';
  };
  const card=order=>{
    const titleId=`order-${esc(order.order_id)}`;
    const items=order.items.map(item=>`<li><span class="staff-order-card__size">${esc(item.size_name)}</span><span>${esc(plural(item.trays,'tray'))} · ${esc(item.quantity_eggs)} eggs</span>${item.line_total?`<span class="staff-order-card__line">${esc(formatPeso(item.line_total))}</span>`:''}</li>`).join('');
    const sale=order.status==='Completed'&&order.sale_no?`<p class="staff-order-card__sale">${icon('receipt')}<span>Recorded as sale <strong>${esc(order.sale_no)}</strong></span></p>`:'';
    const footer=busyOrder===order.order_id?'<span class="staff-order-card__saving" role="status">Saving…</span>':actions(order);
    return `<article class="staff-order-card${busyOrder===order.order_id?' is-busy':''}" aria-labelledby="${titleId}">
      <header class="staff-order-card__head"><div><h3 id="${titleId}">${esc(order.order_id)}</h3><p class="staff-order-card__meta">Ordered ${esc(formatDate(order.created_at))}</p></div>${statusBadge(order.status)}</header>
      <dl class="staff-order-card__customer"><div><dt>Customer</dt><dd>${esc(order.customer_name)}</dd></div><div><dt>Contact</dt><dd>${esc(order.contact_no||'No contact number')}</dd></div></dl>
      <ul class="staff-order-card__items" aria-label="Items in ${esc(order.order_id)}">${items}</ul>
      ${order.notes?`<p class="staff-order-card__note"><strong>Customer note:</strong> ${esc(order.notes)}</p>`:''}${sale}
      <footer class="staff-order-card__foot"><p class="staff-order-card__total"><span>Total</span><strong>${esc(formatPeso(order.total_amount))}</strong></p>${footer?`<div class="order-actions">${footer}</div>`:''}</footer>
    </article>`;
  };
  const heading=()=>`<div class="staff-section-head"><div><h2>Customer orders</h2><p class="helper">Confirm or reject new orders, then complete confirmed orders when the eggs are handed over. Completing records the sale and deducts stock; pending and rejected orders never change stock or revenue.</p></div>${button({label:'Refresh',variant:'secondary',iconName:'refresh',disabled:Boolean(busyOrder),attrs:{'data-refresh-orders':true}})}</div>`;
  const render=()=>{
    const [, , match]=filters.find(([key])=>key===filter);
    const shown=rows.filter(match);
    const counts=Object.fromEntries(filters.map(([key,,test])=>[key,rows.filter(test).length]));
    host.innerHTML=`<section class="panel staff-orders">${heading()}
      <div class="order-filters staff-tabs" role="group" aria-label="Filter orders">${filters.map(([key,label])=>`<button type="button" class="filter-chip staff-tab" data-order-filter="${key}" aria-pressed="${key===filter}">${label}<span class="staff-tab__count">${counts[key]}</span></button>`).join('')}</div>
      <p class="form-feedback" data-order-message role="status"></p>
      ${shown.length?`<div class="staff-order-list">${shown.map(card).join('')}</div>`
        :emptyState({title:rows.length?'No orders match this filter':'No customer orders yet',body:rows.length?'Choose another filter to see other orders.':'Orders placed by customers appear here.'})}</section>`;
    if(notice)showStatus(host.querySelector('[data-order-message]'),notice.kind,notice.message);
  };
  const load=async(keepNotice=false)=>{
    if(!keepNotice)notice=null;
    if(!rows.length)host.innerHTML=`<section class="panel staff-orders">${heading()}${skeleton({variant:'cards',count:3,label:'Loading customer orders…'})}</section>`;
    try{rows=(await api('/staff/orders')).orders;if(!disposed)render();}
    catch(error){if(!disposed)host.innerHTML=`<section class="panel staff-orders"><h2>Customer orders</h2>${alert({tone:'danger',body:error.message,live:true})}<div class="staff-retry">${button({label:'Try again',variant:'secondary',attrs:{'data-refresh-orders':true}})}</div></section>`;}
  };
  const click=async event=>{
    const chip=event.target.closest('[data-order-filter]');
    if(chip){filter=chip.dataset.orderFilter;render();host.querySelector(`[data-order-filter="${CSS.escape(filter)}"]`)?.focus();return;}
    if(event.target.closest('[data-refresh-orders]')){if(!busyOrder)await load();return;}
    const action=event.target.closest('[data-order-status]');if(!action||busyOrder)return;
    const id=action.dataset.orderId,next=action.dataset.orderStatus;
    const order=rows.find(row=>row.order_id===id);
    if(!await confirm(questions[next](id,order))||disposed||busyOrder)return;
    busyOrder=id;say('status','');render();
    try{
      const result=await api(`/staff/orders/${encodeURIComponent(id)}/status`,{method:'PATCH',body:JSON.stringify({status:next})});
      busyOrder=null;
      toast(`Order ${id} ${done[next]}${result.order?.sale_no?' (sale '+result.order.sale_no+')':''}.`);
      if(next==='Completed')await onCompleted();
      if(!disposed)await load(true);
    }catch(error){
      busyOrder=null;
      if(disposed)return;
      notice={kind:'error',message:error.message};
      // Another staff member may have changed the order; refresh so the buttons match its real status.
      if(error.status===409||error.status===404)await load(true);else render();
    }
  };
  host.addEventListener('click',click);void load();return()=>{disposed=true;host.removeEventListener('click',click);};
}
