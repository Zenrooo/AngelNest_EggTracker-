import { escapeHtml as esc, formatPeso, setBusy, showStatus, renderError } from './ui.js';

export const canViewCustomers = role => ['Farm Manager', 'Sales Staff', 'Accountant'].includes(role);
export const canManageCustomers = role => ['Farm Manager', 'Sales Staff'].includes(role);
export function customerErrors(data) {
  const errors = {};
  const name = data.customer_name?.trim() || '';
  if (!name || [...name].length > 50 || /[\u0000-\u001f\u007f]/.test(data.customer_name || ''))
    errors.customer_name = 'Enter a name of 1 to 50 characters without control characters.';
  const contact = data.contact_no || '';
  if (contact && !/^09\d{9}$/.test(contact)) errors.contact_no = 'Enter 11 digits beginning with 09, or leave blank.';
  return errors;
}
export const saleLines = lines => (lines || []).map(line => `${line.size_id} × ${line.quantity}`).join(', ');
export function accountErrors(data) {
  const errors = {};
  const email = (data.email || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 254) errors.email = 'Enter a valid email address.';
  const password = data.password || '';
  if (password.length < 10 || password.length > 72) errors.password = 'Use 10 to 72 characters.';
  return errors;
}
export function customerPatch(original, data) {
  const patch = {};
  if (data.customer_name.trim() !== original.customer_name) patch.customer_name = data.customer_name.trim();
  if ((data.contact_no || null) !== original.contact_no) patch.contact_no = data.contact_no || null;
  return patch;
}
function fields(prefix, customer = {}) {
  return `<div class="field"><label for="${prefix}-name">Customer name</label><input id="${prefix}-name" name="customer_name" value="${esc(customer.customer_name)}" required aria-describedby="${prefix}-name-error"><p class="field-error" id="${prefix}-name-error"></p></div>
    <div class="field"><label for="${prefix}-contact">Mobile number (optional)</label><input id="${prefix}-contact" name="contact_no" type="tel" inputmode="tel" autocomplete="tel" value="${esc(customer.contact_no)}" aria-describedby="${prefix}-contact-hint ${prefix}-contact-error"><p class="field-hint" id="${prefix}-contact-hint">${prefix === 'customer-create' ? 'Optional. Enter an 11-digit mobile number beginning with 09.' : '11 digits beginning with 09. Leave blank to clear a saved number.'}</p><p class="field-error" id="${prefix}-contact-error"></p></div>`;
}
function validateCustomer(form) {
  const data = Object.fromEntries(new FormData(form));
  const errors = customerErrors(data);
  for (const field of ['customer_name', 'contact_no']) {
    const input = form.elements[field];
    input.setAttribute('aria-invalid', String(Boolean(errors[field])));
    form.querySelector('#' + input.id + '-error').textContent = errors[field] || '';
  }
  if (Object.keys(errors).length) form.elements[Object.keys(errors)[0]].focus();
  return Object.keys(errors).length ? null : data;
}
function searchValue(input) {
  const value = input.value.trim();
  if ([...value].length > 50 || /[\u0000-\u001f\u007f]/.test(value)) throw new Error('Search must contain up to 50 characters without control characters.');
  return value;
}
const pathFor = query => '/customers' + (query ? '?search=' + encodeURIComponent(query) : '');
const status = '<p class="form-feedback" role="status" tabindex="-1"></p>';

export function mountCustomers(host, api, role) {
  let disposed = false, version = 0, detailVersion = 0, current = null, saving = false, query = '';
  const manage = canManageCustomers(role);
  if (!canViewCustomers(role)) { host.innerHTML = '<p class="empty">Your account cannot access customers.</p>'; return () => {}; }
  host.innerHTML = `<div class="work-grid${manage ? '' : ' single-column'}">
    ${manage ? `<section class="panel form-panel"><h2>Add customer</h2><form id="customer-create" novalidate>${fields('customer-create')}${status}<button class="button primary" type="submit">Save customer</button></form></section>` : ''}
    <section class="panel"><h2>Customers</h2><form id="customer-search" class="customer-search" role="search" novalidate><div class="field"><label for="customer-query">Search by name or customer ID</label><input id="customer-query" name="search" type="search" maxlength="50"></div><button class="button secondary" type="submit">Search</button><button class="text-button" type="button" data-clear-search>Clear</button></form><div data-customer-list aria-live="polite"></div></section></div>
    ${manage ? '<section class="panel customer-profile" hidden><h2>Customer details</h2><div data-customer-detail></div></section>' : ''}`;
  const list = host.querySelector('[data-customer-list]');
  async function load() {
    const ticket = ++version;
    list.removeAttribute('role');
    list.innerHTML = '<p class="loading" role="status">Loading customers…</p>';
    try {
      const { customers } = await api(pathFor(query));
      if (disposed || ticket !== version) return false;
      list.innerHTML = customers.length ? `<div class="table-wrap" role="region" aria-label="Customers" tabindex="0"><table><thead><tr><th scope="col">Customer ID</th><th scope="col">Name</th>${manage ? '<th scope="col">Action</th>' : ''}</tr></thead><tbody>${customers.map(c => `<tr><td>${esc(c.customer_id)}</td><td>${esc(c.customer_name)}</td>${manage ? `<td><button class="text-button" type="button" data-customer-id="${esc(c.customer_id)}">View / edit<span class="sr-only"> ${esc(c.customer_name)}</span></button></td>` : ''}</tr>`).join('')}</tbody></table></div>` : '<p class="empty">No customers match this search.</p>';
      list.insertAdjacentHTML('beforeend', `<p class="history-count">${customers.length} ${customers.length === 1 ? 'customer' : 'customers'}${customers.length >= 500 ? ' shown (list limit reached)' : ''}</p>`);
      return true;
    } catch (error) {
      if (!disposed && ticket === version) renderError(list, error.message, load);
      return false;
    }
  }
  const search = host.querySelector('#customer-search');
  search.addEventListener('submit', event => {
    event.preventDefault(); event.stopPropagation();
    try { query = searchValue(search.elements.search); void load(); }
    catch (error) { list.textContent = error.message; list.setAttribute('role', 'alert'); }
  });
  host.querySelector('[data-clear-search]').addEventListener('click', () => { search.reset(); query = ''; list.removeAttribute('role'); void load(); });
  async function loadAccount(id, ticket) {
    const box = host.querySelector('[data-customer-account]');
    try {
      const { account } = await api('/customers/' + encodeURIComponent(id) + '/account');
      if (disposed || ticket !== detailVersion) return;
      if (account) { box.innerHTML = `<p>This customer signs in with <strong>${esc(account.login_email)}</strong>.</p><p class="helper">Forgotten password? Ask the farm administrator to reset it in Supabase.</p>`; return; }
      box.innerHTML = `<form id="customer-account" novalidate><div class="field"><label for="account-email">Customer email</label><input id="account-email" name="email" type="email" autocomplete="off" required></div><div class="field"><label for="account-password">Temporary password (10 to 72 characters)</label><input id="account-password" name="password" type="text" autocomplete="off" required></div><p class="form-feedback" role="status" tabindex="-1"></p><button class="button primary" type="submit">Create customer login</button></form>`;
      box.querySelector('form').addEventListener('submit', event => createAccount(event, id, box));
    } catch (error) { if (!disposed && ticket === detailVersion) renderError(box, error.message, () => loadAccount(id, ticket)); }
  }
  async function createAccount(event, id, box) {
    event.preventDefault(); event.stopPropagation();
    const form = event.target, region = form.querySelector('.form-feedback'), button = form.querySelector('button');
    const data = Object.fromEntries(new FormData(form)), errors = accountErrors(data);
    if (Object.keys(errors).length) { showStatus(region, 'error', Object.values(errors)[0]); return; }
    setBusy(button, true); showStatus(region, 'status', '');
    try {
      const { account } = await api('/customers/' + encodeURIComponent(id) + '/account', { method: 'POST', body: JSON.stringify({ email: data.email.trim(), password: data.password }) });
      if (disposed) return;
      box.innerHTML = `<p role="status">Login created for <strong>${esc(account.login_email)}</strong>. Give the customer this email and the temporary password. They sign in at the Customer sign-in page and can change the password there.</p>`;
    } catch (error) { if (!disposed) { showStatus(region, 'error', error.message); setBusy(button, false); } }
  }
  async function loadHistory(id, ticket) {
    const box = host.querySelector('[data-customer-history]');
    try {
      const { sales } = await api('/customers/' + encodeURIComponent(id) + '/sales');
      if (disposed || ticket !== detailVersion) return;
      box.innerHTML = sales.length ? `<div class="table-wrap" role="region" aria-label="Purchase history" tabindex="0"><table><thead><tr><th scope="col">Sale ID</th><th scope="col">Date</th><th scope="col">Type</th><th scope="col">Eggs sold</th><th scope="col">Total</th></tr></thead><tbody>${sales.map(sale => `<tr><td>${esc(sale.sale_no)}</td><td>${esc(sale.sale_date)}</td><td>${esc(sale.sale_type)}</td><td>${esc(saleLines(sale.lines))}</td><td>${esc(formatPeso(sale.total_amount))}</td></tr>`).join('')}</tbody></table></div><p class="history-count">${sales.length} ${sales.length === 1 ? 'sale' : 'sales'}</p>` : '<p class="empty">No purchases recorded for this customer yet.</p>';
    } catch (error) { if (!disposed && ticket === detailVersion) renderError(box, error.message, () => loadHistory(id, ticket)); }
  }
  async function open(id) {
    if (saving) return;
    const ticket = ++detailVersion;
    const panel = host.querySelector('.customer-profile'), detail = host.querySelector('[data-customer-detail]');
    panel.hidden = false;
    current = null;
    detail.innerHTML = '<p role="status">Loading customer details…</p>';
    try {
      const { customer } = await api('/customers/' + encodeURIComponent(id));
      if (disposed || ticket !== detailVersion) return;
      current = customer;
      detail.innerHTML = `<p class="helper">${esc(id)}</p><form id="customer-edit" novalidate>${fields('customer-edit', customer)}${status}<button class="button primary" type="submit">Save corrections</button></form><section class="customer-history" aria-labelledby="customer-history-title"><h3 id="customer-history-title">Purchase history</h3><div data-customer-history><p role="status">Loading purchases…</p></div></section><section class="customer-account" aria-labelledby="customer-account-title"><h3 id="customer-account-title">Customer login</h3><div data-customer-account><p role="status">Checking login…</p></div></section>`;
      detail.querySelector('input').focus();
      detail.querySelector('form').addEventListener('submit', saveEdit);
      void loadHistory(id, ticket);
      void loadAccount(id, ticket);
    } catch (error) { if (!disposed && ticket === detailVersion) renderError(detail, error.message, () => open(id)); }
  }
  host.addEventListener('click', event => {
    const button = event.target.closest('[data-customer-id]');
    if (button && manage) void open(button.dataset.customerId);
  });
  const create = host.querySelector('#customer-create');
  create?.addEventListener('submit', async event => {
    event.preventDefault(); event.stopPropagation();
    if (create.dataset.busy) return;
    const data = validateCustomer(create);
    if (!data) return;
    create.dataset.busy = 'true';
    const button = create.querySelector('button'), region = create.querySelector('.form-feedback');
    setBusy(button, true); showStatus(region, 'status', '');
    // Keep field values stable until the request completes.
    create.querySelectorAll('input').forEach(input => { input.disabled = true; });
    try {
      const { customer } = await api('/customers', { method: 'POST', body: JSON.stringify({ customer_name: data.customer_name.trim(), contact_no: data.contact_no || null }) });
      if (disposed) return;
      create.reset();
      query = ''; search.reset();
      showStatus(region, 'success', 'Customer saved: ' + customer.customer_id + '.');
      if (!await load() && !disposed) showStatus(region, 'warning', 'Customer saved: ' + customer.customer_id + '. The list could not refresh. Use Try again before entering it again.');
    } catch (error) { if (!disposed) showStatus(region, 'error', error.message); }
    finally { delete create.dataset.busy; setBusy(button, false); create.querySelectorAll('input').forEach(input => { input.disabled = false; }); }
  });
  async function saveEdit(event) {
    event.preventDefault(); event.stopPropagation();
    if (saving || !current) return;
    const form = event.target, data = validateCustomer(form);
    if (!data) return;
    const patch = customerPatch(current, data), region = form.querySelector('.form-feedback');
    if (!Object.keys(patch).length) { showStatus(region, 'status', 'No changes to save.'); return; }
    saving = true;
    const button = form.querySelector('button');
    setBusy(button, true);
    form.querySelectorAll('input').forEach(input => { input.disabled = true; });
    try {
      const { customer } = await api('/customers/' + encodeURIComponent(current.customer_id), { method: 'PATCH', body: JSON.stringify(patch) });
      if (disposed) return;
      current = customer;
      form.elements.customer_name.value = customer.customer_name;
      form.elements.contact_no.value = customer.contact_no || '';
      showStatus(region, 'success', 'Customer corrections saved.');
      if (!await load() && !disposed) showStatus(region, 'warning', 'Corrections saved. The list could not refresh. Use Try again.');
    } catch (error) { if (!disposed) showStatus(region, 'error', error.message); }
    finally { saving = false; setBusy(button, false); form.querySelectorAll('input').forEach(input => { input.disabled = false; }); }
  }
  void load();
  return () => { disposed = true; version++; detailVersion++; };
}

export function mountCustomerSelector(host, api) {
  let disposed = false, version = 0, selected = null;
  host.innerHTML = `<fieldset class="customer-picker"><legend>Customer</legend><div class="field"><label for="sale-customer-search">Search by name or ID</label><input id="sale-customer-search" type="search" maxlength="50"></div><button class="button secondary" type="button" data-search-customer>Find customers</button><div data-customer-results aria-live="polite"></div><p data-selected-customer role="status">No customer selected. Optional for walk-in sales.</p><button class="text-button" type="button" data-clear-customer>Clear selection</button><a href="#customers" class="text-button">Add or correct a customer</a></fieldset>`;
  const input = host.querySelector('input'), results = host.querySelector('[data-customer-results]'), feedback = host.querySelector('[data-selected-customer]');
  function choose(customer) { selected = customer; feedback.textContent = customer ? customer.customer_name + ' (' + customer.customer_id + ')' : 'No customer selected. Optional for walk-in sales.'; }
  async function search() {
    const ticket = ++version;
    let query;
    try { query = searchValue(input); } catch (error) { results.textContent = error.message; return; }
    results.innerHTML = '<p role="status">Loading customers…</p>';
    try {
      const { customers } = await api(pathFor(query));
      if (disposed || ticket !== version) return;
      if (!customers.length) { results.innerHTML = '<p class="empty">No customers match this search.</p>'; return; }
      results.innerHTML = '<label for="sale-customer-results">Search results</label><select id="sale-customer-results"><option value="">Choose a customer</option>' + customers.map(c => '<option value="' + esc(c.customer_id) + '">' + esc(c.customer_name) + ' (' + esc(c.customer_id) + ')</option>').join('') + '</select>';
      results.querySelector('select').addEventListener('change', event => { choose(customers.find(c => c.customer_id === event.target.value) || null); });
    } catch (error) { if (!disposed && ticket === version) renderError(results, error.message, search); }
  }
  host.querySelector('[data-search-customer]').addEventListener('click', () => void search());
  input.addEventListener('keydown', event => { if (event.key === 'Enter') { event.preventDefault(); event.stopPropagation(); void search(); } });
  host.querySelector('[data-clear-customer]').addEventListener('click', () => { choose(null); const select = results.querySelector('select'); if (select) select.value = ''; });
  return {
    async verify(required) {
      const customer = selected;
      if (!customer) { if (required) throw new Error('Select a customer for a completed online sale.'); return null; }
      try {
        const { customer: fresh } = await api('/customers/' + encodeURIComponent(customer.customer_id));
        if (disposed) throw new Error('The sale form was closed.');
        choose(fresh);
        return fresh.customer_id;
      } catch (error) {
        if (!disposed && error.status === 404) { choose(null); results.textContent = 'This customer is no longer available. Search and select another customer.'; }
        throw error;
      }
    },
    setBusy(busy) { host.querySelector('fieldset').disabled = busy; },
    reset() { choose(null); input.value = ''; results.innerHTML = ''; version++; },
    dispose() { disposed = true; version++; },
  };
}

