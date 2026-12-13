// Reports (Phase 8): printable tables built only from data the existing endpoints already return.
// No new endpoints and no date-range summaries. Each report is a table with totals and a Print
// button; the print stylesheet (reports.css) hides the staff navigation and controls.
import './reports.css';
import { escapeHtml as esc, formatQuantity as qty, formatPeso, formatCentavos, toCentavos, formatDate, isValidDate, todayLocalISO } from './ui.js';
import { alert, brandLogo, button, emptyState, selectTab, statusBadge, stockBadge, table, tabs } from './components.js';
import { brand } from './config/brand.js';
import { availability, TRAY_SIZE } from './store-catalog.js';

const SALE_ID = /^SAL-\d{6}$/;
const counted = (count, noun) => `${qty(count)} ${noun}${count === 1 ? '' : 's'}`;
// 60 → "2 trays (60 eggs)", 7 → "7 eggs", 37 → "1 tray + 7 eggs (37 eggs)".
function quantityText(eggs) {
  const trays = Math.floor(eggs / TRAY_SIZE), loose = eggs % TRAY_SIZE;
  if (!trays) return counted(loose, 'egg');
  return [counted(trays, 'tray'), loose ? counted(loose, 'egg') : ''].filter(Boolean).join(' + ') + ` (${qty(eggs)} eggs)`;
}
function sumCentavos(values) {
  let total = 0n;
  for (const value of values) { try { total += toCentavos(value); } catch { /* malformed amounts are left out */ } }
  return total;
}
const loading = label => `<p class="loading" role="status">${esc(label)}</p>`;
const failure = error => `${alert({ tone: 'danger', body: error?.message || 'This report could not load.', live: true })}<div class="staff-retry">${button({ label: 'Try again', variant: 'secondary', attrs: { 'data-retry-report': true } })}</div>`;
const printButton = label => button({ label: 'Print', variant: 'secondary', iconName: 'printer', srLabel: label || '', attrs: { 'data-print-report': true } });

/**
 * @param host  element to render into
 * @param api   the staff API client
 * @param data  key => Promise<rows> for the cached staff resources (sizes, production, inventory, categories)
 * @param canSales     role may read sales (customer sales, invoice)
 * @param canExpenses  role may read expenses
 * @param invoice      optional sale number to open in the Sales invoice tab
 */
export function mountReports(host, { api, data, canSales = false, canExpenses = false, invoice = '' }) {
  let disposed = false, ticket = 0, range = { from: '', to: '' }, category = '', customer = null, customerSearch = 0, invoiceId = '';
  const expenseCache = new Map(), customerCache = new Map(), invoiceCache = new Map();
  const reports = [
    { id: 'production', label: 'Daily production', dated: true },
    { id: 'inventory', label: 'Inventory by size', dated: false },
    ...(canExpenses ? [{ id: 'expenses', label: 'Expenses', dated: true }] : []),
    ...(canSales ? [{ id: 'customer', label: 'Customer sales', dated: true }, { id: 'invoice', label: 'Sales invoice', dated: false }] : []),
  ];
  const startInvoice = canSales && SALE_ID.test(invoice) ? invoice : '';
  let active = startInvoice ? 'invoice' : 'production';

  const tools = {
    expenses: `<div class="report-tools"><div class="field"><label for="report-expense-category">Category</label><select id="report-expense-category" data-expense-category><option value="">All categories</option></select></div></div>`,
    customer: `<form class="report-tools" id="report-customer-form" role="search" aria-label="Find a customer" novalidate><div class="field"><label for="report-customer-search">Customer name or ID</label><input id="report-customer-search" name="q" type="search" maxlength="50" autocomplete="off"></div>${button({ label: 'Find customers', variant: 'secondary', type: 'submit' })}<div class="report-tools__results" data-customer-results></div></form>`,
    invoice: `<form class="report-tools" id="report-invoice-form" novalidate><div class="field"><label for="report-invoice-id">Sale number</label><input id="report-invoice-id" name="sale" maxlength="10" autocomplete="off" placeholder="SAL-000001" aria-describedby="report-invoice-id-error" value="${esc(startInvoice)}"><p class="field-error" id="report-invoice-id-error"></p></div>${button({ label: 'Show invoice', variant: 'secondary', type: 'submit' })}</form>`,
  };
  host.innerHTML = `<section class="panel reports" aria-labelledby="reports-title">
    <div class="staff-section-head"><div><h2 id="reports-title">Reports</h2><p class="helper">Built from the records already in ${esc(brand.appName)}. Choose a report, set the dates if it uses them, then print.</p></div></div>
    <form class="history-filter report-range" id="report-range" aria-label="Report dates" novalidate>
      <div class="field"><label for="report-from">From</label><input id="report-from" name="from" type="date" max="${esc(todayLocalISO())}"></div>
      <div class="field"><label for="report-to">To</label><input id="report-to" name="to" type="date" max="${esc(todayLocalISO())}"></div>
      <button class="text-button" type="button" data-clear-range>Clear dates</button>
      <p class="report-range__scope" data-range-scope></p>
    </form>
    <p class="form-feedback" data-range-error role="alert"></p>
    ${tabs({ id: 'report-tabs', label: 'Reports', selected: active, items: reports.map(r => ({ id: r.id, label: r.label, panel: `<div class="report" data-report="${r.id}">${tools[r.id] || ''}<div class="report-body" data-body></div></div>` })) })}
  </section>`;
  const rangeForm = host.querySelector('#report-range'), rangeError = host.querySelector('[data-range-error]');
  const body = id => host.querySelector(`[data-report="${id}"] [data-body]`);

  function rangeText() {
    const { from, to } = range;
    if (from && to) return from === to ? formatDate(from) : `${formatDate(from)} to ${formatDate(to)}`;
    if (from) return `From ${formatDate(from)}`;
    if (to) return `Up to ${formatDate(to)}`;
    return 'All recorded dates';
  }
  const inRange = value => (!range.from || value >= range.from) && (!range.to || value <= range.to);
  function paintScope() {
    const report = reports.find(r => r.id === active);
    host.querySelector('[data-range-scope]').textContent = report?.dated ? `Applies to this report: ${rangeText()}.` : `${report?.label || 'This report'} does not use the date range.`;
  }
  // Report header: title and scope on screen; the brand line and print date appear on paper only.
  function head(title, meta, printLabel) {
    return `<div class="report-head"><div class="report-head__text"><p class="report-print-only report-head__brand">${esc(brand.name)} · ${esc(brand.appName)}</p><h3>${esc(title)}</h3><p class="report-head__meta">${esc(meta)}</p><p class="report-print-only report-head__printed">Printed ${esc(formatDate(todayLocalISO()))}</p></div><div class="report-actions">${printButton(printLabel)}</div></div>`;
  }
  const note = text => text ? `<p class="report-note">${esc(text)}</p>` : '';

  async function productionReport() {
    const [sizes, records] = await Promise.all([data('sizes'), data('production')]);
    const days = new Map();
    for (const record of records) {
      if (!inRange(record.production_date)) continue;
      const day = days.get(record.production_date) || { date: record.production_date, records: 0, sizes: {} };
      day.records++;
      for (const line of record.lines || []) day.sizes[line.size_id] = (day.sizes[line.size_id] || 0) + Number(line.quantity || 0);
      days.set(record.production_date, day);
    }
    const rows = [...days.values()].sort((a, b) => b.date.localeCompare(a.date));
    const dayTotal = day => sizes.reduce((sum, size) => sum + (day.sizes[size.size_id] || 0), 0);
    const sizeTotal = size => rows.reduce((sum, day) => sum + (day.sizes[size.size_id] || 0), 0);
    const filtered = Boolean(range.from || range.to);
    return head('Daily production', `${rangeText()} · ${counted(rows.length, 'day')}`, 'daily production report')
      + table({
        caption: `Daily production, ${rangeText()}`,
        columns: [{ label: 'Date' }, { label: 'Records', numeric: true }, ...sizes.map(size => ({ label: size.size_name, numeric: true })), { label: 'Total eggs', numeric: true }],
        rows: rows.map(day => [esc(formatDate(day.date)), qty(day.records), ...sizes.map(size => qty(day.sizes[size.size_id] || 0)), `<strong>${qty(dayTotal(day))}</strong>`]),
        footer: rows.length ? ['Total', qty(rows.reduce((n, d) => n + d.records, 0)), ...sizes.map(size => qty(sizeTotal(size))), qty(rows.reduce((n, d) => n + dayTotal(d), 0))] : null,
        empty: emptyState({ title: filtered ? 'No production in these dates' : 'No production recorded yet', body: filtered ? 'Try a wider date range, or clear the dates.' : '', iconName: 'egg' }),
      })
      + note(records.length >= 500 ? 'Based on the latest 500 production records. Older records are not included.' : '');
  }

  async function inventoryReport() {
    const [sizes, inventory] = await Promise.all([data('sizes'), data('inventory')]);
    const stock = new Map(inventory.map(row => [row.size_id, row]));
    const rows = sizes.map(size => {
      const snapshot = stock.get(size.size_id), eggs = Number(snapshot?.available_stock) || 0;
      return { name: size.size_name, eggs, trays: Math.floor(eggs / TRAY_SIZE), loose: eggs % TRAY_SIZE, date: snapshot?.inventory_date || '' };
    });
    const total = key => rows.reduce((sum, row) => sum + row[key], 0);
    return head('Inventory by size', `Current stock · ${counted(rows.length, 'egg size')}`, 'inventory report')
      + table({
        caption: 'Inventory by size',
        columns: [{ label: 'Egg size' }, { label: 'Full trays', numeric: true }, { label: 'Loose eggs', numeric: true }, { label: 'Available eggs', numeric: true }, { label: 'Stock status' }, { label: 'Last updated' }],
        rows: rows.map(row => [esc(row.name), qty(row.trays), qty(row.loose), `<strong>${qty(row.eggs)}</strong>`, stockBadge(availability(row.trays)), row.date ? esc(formatDate(row.date)) : 'No record']),
        footer: rows.length ? ['Total', qty(total('trays')), qty(total('loose')), qty(total('eggs')), '', ''] : null,
        empty: emptyState({ title: 'No egg sizes yet', iconName: 'box' }),
      })
      + note(`Latest inventory record for each size. 1 tray = ${TRAY_SIZE} eggs.`);
  }

  async function expensesReport() {
    const categories = await data('categories');
    const select = host.querySelector('[data-expense-category]');
    if (select && select.options.length === 1) {
      select.insertAdjacentHTML('beforeend', categories.map(c => `<option value="${esc(c.category_id)}">${esc(c.category_name)}</option>`).join(''));
      select.value = category;
    }
    const params = new URLSearchParams();
    if (range.from) params.set('from', range.from);
    if (range.to) params.set('to', range.to);
    if (category) params.set('category_id', category);
    const key = params.toString();
    if (!expenseCache.has(key)) expenseCache.set(key, (await api('/expenses' + (key ? '?' + key : ''))).expenses);
    const rows = expenseCache.get(key);
    const categoryName = id => categories.find(c => c.category_id === id)?.category_name || id;
    const scope = [rangeText(), category ? categoryName(category) : 'All categories'].join(' · ');
    return head('Expenses', `${scope} · ${counted(rows.length, 'expense')}`, 'expenses report')
      + table({
        caption: `Expenses, ${scope}`,
        columns: [{ label: 'Date' }, { label: 'Expense ID' }, { label: 'Category' }, { label: 'Description' }, { label: 'Amount', numeric: true }],
        rows: rows.map(row => [esc(formatDate(row.expense_date)), esc(row.expense_id), esc(categoryName(row.category_id)), `<span class="report-wrap">${esc(row.expense_desc)}</span>`, esc(formatPeso(row.amount))]),
        footer: rows.length ? ['Total', '', '', counted(rows.length, 'expense'), formatCentavos(sumCentavos(rows.map(row => row.amount)))] : null,
        empty: emptyState({ title: 'No expenses match', body: 'Try other dates or another category.', iconName: 'wallet' }),
      })
      + note(rows.length >= 500 ? 'Showing the latest 500 matching expenses. The total covers these rows only.' : '');
  }

  async function customerReport() {
    if (!customer) return emptyState({ title: 'Choose a customer', body: 'Search by name or customer ID, then choose a customer to list their completed purchases.', iconName: 'user' });
    const id = customer.customer_id;
    if (!customerCache.has(id)) customerCache.set(id, await api('/customers/' + encodeURIComponent(id) + '/sales'));
    const { sales, limit } = customerCache.get(id);
    const rows = sales.filter(sale => inRange(sale.sale_date));
    const items = sale => sale.lines.map(line => `${esc(line.size_name)}: ${esc(quantityText(Number(line.quantity)))}`).join('<br>');
    return head(`Customer sales: ${customer.customer_name}`, `${id} · ${rangeText()} · ${counted(rows.length, 'purchase')}`, 'customer sales report')
      + table({
        caption: `Purchases by ${customer.customer_name}, ${rangeText()}`,
        columns: [{ label: 'Sale number' }, { label: 'Date' }, { label: 'Type' }, { label: 'Egg sizes and quantities' }, { label: 'Total', numeric: true }, { label: 'Invoice' }],
        rows: rows.map(sale => [esc(sale.sale_no), esc(formatDate(sale.sale_date)), statusBadge(sale.sale_type), `<span class="report-wrap">${items(sale)}</span>`, esc(formatPeso(sale.total_amount)), `<button class="text-button report-no-print" type="button" data-open-invoice="${esc(sale.sale_no)}">View<span class="sr-only"> invoice ${esc(sale.sale_no)}</span></button>`]),
        footer: rows.length ? ['Total', '', '', counted(rows.length, 'purchase'), formatCentavos(sumCentavos(rows.map(sale => sale.total_amount))), ''] : null,
        empty: emptyState({ title: 'No purchases in these dates', body: sales.length ? 'Try a wider date range, or clear the dates.' : 'No completed purchases are recorded for this customer yet.', iconName: 'receipt' }),
      })
      + note(sales.length >= limit ? `Based on the latest ${limit} purchases for this customer.` : '');
  }

  async function invoiceReport() {
    if (!invoiceId) return emptyState({ title: 'Enter a sale number', body: 'Type a sale number such as SAL-000001, or choose an invoice from Sales history or Customer sales.', iconName: 'receipt' });
    if (!invoiceCache.has(invoiceId)) {
      const [{ sale }, sizes] = await Promise.all([api('/sales/' + encodeURIComponent(invoiceId)), data('sizes')]);
      let customerName = '';
      // The customer list endpoint is readable by every role that can read sales.
      if (sale.customer_id) { try { customerName = (await api('/customers?search=' + encodeURIComponent(sale.customer_id))).customers.find(c => c.customer_id === sale.customer_id)?.customer_name || ''; } catch { /* the ID is still shown */ } }
      invoiceCache.set(invoiceId, { sale, sizes, customerName });
    }
    const { sale, sizes, customerName } = invoiceCache.get(invoiceId);
    const sizeName = id => sizes.find(size => size.size_id === id)?.size_name || id;
    const customerText = sale.customer_id ? (customerName ? `${customerName} (${sale.customer_id})` : sale.customer_id) : 'Walk-in (no account)';
    const contact = [brand.contact.address, brand.contact.phone, brand.contact.email].filter(Boolean);
    return `<article class="invoice" aria-labelledby="invoice-title">
      <header class="invoice__head"><div class="invoice__from">${brandLogo({ size: 'md' })}${contact.map(line => `<p>${esc(line)}</p>`).join('')}</div>
        <div class="invoice__title"><h3 id="invoice-title">Sales invoice</h3><p class="invoice__number">${esc(sale.sale_no)}</p><div class="report-actions">${printButton('invoice ' + sale.sale_no)}</div></div></header>
      <dl class="invoice__meta"><div><dt>Date</dt><dd>${esc(formatDate(sale.sale_date))}</dd></div><div><dt>Sale type</dt><dd>${statusBadge(sale.sale_type)}</dd></div><div><dt>Customer</dt><dd>${esc(customerText)}</dd></div><div><dt>Recorded by</dt><dd>${esc(sale.employee_id || '—')}</dd></div></dl>
      ${table({
        caption: `Items in sale ${sale.sale_no}`,
        columns: [{ label: 'Egg size' }, { label: 'Quantity' }, { label: 'Price per egg', numeric: true }, { label: 'Amount', numeric: true }],
        rows: sale.lines.map(line => [esc(sizeName(line.size_id)), esc(quantityText(Number(line.quantity))), esc(formatPeso(line.unit_price)), esc(formatPeso(line.line_total))]),
        footer: ['Total', esc(counted(sale.lines.reduce((sum, line) => sum + Number(line.quantity), 0), 'egg')), '', `<strong>${esc(formatPeso(sale.total_amount))}</strong>`],
      })}
      <p class="report-note">Printed ${esc(formatDate(todayLocalISO()))} from ${esc(brand.appName)} sales records.</p>
    </article>`;
  }

  const builders = { production: productionReport, inventory: inventoryReport, expenses: expensesReport, customer: customerReport, invoice: invoiceReport };
  async function render(id = active) {
    const target = body(id);
    if (!target || !builders[id]) return;
    const mine = ++ticket;
    target.innerHTML = loading('Loading report…');
    try {
      const html = await builders[id]();
      if (!disposed && mine === ticket) target.innerHTML = html;
    } catch (error) {
      if (disposed || mine !== ticket) return;
      if (id === 'invoice') invoiceCache.delete(invoiceId);
      target.innerHTML = failure(error);
    }
  }

  // Date range: both dates optional; the start must not be after the end.
  rangeForm.addEventListener('input', () => {
    const from = rangeForm.elements.from.value, to = rangeForm.elements.to.value;
    if ((from && !isValidDate(from)) || (to && !isValidDate(to))) return;
    if (from && to && from > to) { rangeError.dataset.kind = 'error'; rangeError.textContent = 'The start date must be on or before the end date.'; return; }
    rangeError.textContent = '';
    range = { from, to };
    paintScope();
    if (reports.find(r => r.id === active)?.dated) void render();
  });
  rangeForm.addEventListener('submit', event => { event.preventDefault(); event.stopPropagation(); });
  host.querySelector('[data-clear-range]').addEventListener('click', () => {
    rangeForm.reset(); rangeError.textContent = ''; range = { from: '', to: '' }; paintScope();
    if (reports.find(r => r.id === active)?.dated) void render();
  });
  host.addEventListener('ui-tabchange', event => { active = event.detail.id; paintScope(); void render(); });
  host.addEventListener('change', event => {
    if (event.target.matches('[data-expense-category]')) { category = event.target.value; void render('expenses'); }
    if (event.target.matches('#report-customer-results')) {
      const option = event.target.selectedOptions[0];
      customer = option?.value ? { customer_id: option.value, customer_name: option.dataset.name } : null;
      void render('customer');
    }
  });
  // Customer search for the Customer sales report (same endpoint as the Customers page).
  host.querySelector('#report-customer-form')?.addEventListener('submit', async event => {
    event.preventDefault(); event.stopPropagation();
    const form = event.currentTarget, results = form.querySelector('[data-customer-results]'), value = form.elements.q.value.trim();
    if (!value || [...value].length > 50 || /[\u0000-\u001f\u007f]/.test(value)) { results.innerHTML = `<p class="field-error" role="alert">Enter 1 to 50 characters to search.</p>`; return; }
    const mine = ++customerSearch;
    results.innerHTML = loading('Searching customers…');
    try {
      const { customers } = await api('/customers?search=' + encodeURIComponent(value));
      if (disposed || mine !== customerSearch) return;
      results.innerHTML = customers.length
        ? `<div class="field"><label for="report-customer-results">Choose a customer</label><select id="report-customer-results"><option value="">Choose a customer</option>${customers.map(c => `<option value="${esc(c.customer_id)}" data-name="${esc(c.customer_name)}">${esc(c.customer_name)} (${esc(c.customer_id)})</option>`).join('')}</select></div>`
        : '<p class="report-note" role="status">No customers match this search.</p>';
      results.querySelector('select')?.focus();
    } catch (error) { if (!disposed && mine === customerSearch) results.innerHTML = `<p class="field-error" role="alert">${esc(error.message)}</p>`; }
  });
  function showInvoice(id, { focusTab = false } = {}) {
    invoiceId = id;
    const input = host.querySelector('#report-invoice-id');
    if (input) { input.value = id; input.removeAttribute('aria-invalid'); host.querySelector('#report-invoice-id-error').textContent = ''; }
    if (active !== 'invoice') selectTab(host.querySelector('[data-ui-tabs]'), 'invoice', { focus: focusTab });
    else void render('invoice');
  }
  host.querySelector('#report-invoice-form')?.addEventListener('submit', event => {
    event.preventDefault(); event.stopPropagation();
    const input = event.currentTarget.elements.sale, value = input.value.trim().toUpperCase(), error = host.querySelector('#report-invoice-id-error');
    if (!SALE_ID.test(value)) { input.setAttribute('aria-invalid', 'true'); error.textContent = 'Enter a sale number such as SAL-000001.'; input.focus(); return; }
    showInvoice(value);
  });
  host.addEventListener('click', event => {
    const target = event.target.closest('button');
    if (!target) return;
    if (target.matches('[data-print-report]')) window.print();
    else if (target.matches('[data-retry-report]')) void render();
    else if (target.dataset.openInvoice) showInvoice(target.dataset.openInvoice, { focusTab: true });
  });

  paintScope();
  if (startInvoice) invoiceId = startInvoice;
  void render();
  return () => { disposed = true; ticket++; customerSearch++; };
}
