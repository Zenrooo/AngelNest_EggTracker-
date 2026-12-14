// Component preview page (Phase 1, development only): http://127.0.0.1:5173/ui-kit.html
// Shows every reusable component once. Product, stat and table examples use the live public
// catalog (/api/public/catalog); nothing here invents farm data.
import './tokens.css';
import './components.css';
import { escapeHtml as esc, formatPeso, formatQuantity } from './ui.js';
import { brand } from './config/brand.js';
import { availability, fetchCatalog } from './store-catalog.js';
import {
  alert, badge, brandLogo, button, card, confirmDialog, emptyState, loadBrandFonts, passwordField,
  productCard, selectField, setFieldError, skeleton, statCard, statusBadge, stepper, stockBadge,
  table, tabs, textField, toast,
} from './components.js';

loadBrandFonts();
const root = document.querySelector('#ui-kit');
const swatches = [
  ['--color-primary', 'Primary (rose)'], ['--color-primary-strong', 'Primary strong'], ['--color-primary-soft', 'Primary soft'],
  ['--color-accent', 'Accent (sky)'], ['--color-gold', 'Gold (straw)'], ['--color-bg', 'Background (cream)'],
  ['--color-surface', 'Surface'], ['--color-ink', 'Ink'], ['--color-muted', 'Muted text'],
  ['--color-success', 'Success'], ['--color-warning', 'Warning'], ['--color-danger', 'Danger'],
];

root.innerHTML = `<main class="kit">
  <header class="kit-head">${brandLogo({ size: 'xl' })}<div><h1>Component preview</h1><p>${esc(brand.appName)} design system for ${esc(brand.name)}. Development-only page; it is not included in the production build.</p></div></header>

  <section aria-labelledby="k-colors"><h2 id="k-colors">Colour tokens</h2><p>From tokens.css. Contrast ratios are listed at the top of that file.</p>
    <div class="kit-swatches">${swatches.map(([token, label]) => `<div class="kit-swatch"><span style="background:var(${token})"></span><div><strong>${esc(label)}</strong><br><code>${esc(token)}</code></div></div>`).join('')}</div></section>

  <section aria-labelledby="k-buttons"><h2 id="k-buttons">Buttons</h2><p>Minimum height 44px. Focus ring is visible on keyboard focus.</p>
    <div class="ui-row">${button({ label: 'Primary' })}${button({ label: 'Secondary', variant: 'secondary' })}${button({ label: 'Accent', variant: 'accent' })}${button({ label: 'Danger', variant: 'danger' })}${button({ label: 'Ghost', variant: 'ghost' })}${button({ label: 'Small', size: 'sm', variant: 'secondary' })}${button({ label: 'Disabled', disabled: true })}${button({ label: 'Link button', variant: 'secondary', href: '#k-buttons', iconName: 'arrowLeft' })}</div></section>

  <section aria-labelledby="k-forms"><h2 id="k-forms">Form fields</h2><p>Visible labels, hints, inline errors and a show/hide password toggle. Submit with an empty email to see the error state.</p>
    <form class="kit-form ui-stack" id="kit-form" novalidate>
      ${textField({ id: 'kit-email', name: 'email', label: 'Email', type: 'email', required: true, hint: 'We only use this to send order updates.', attrs: { autocomplete: 'off' } })}
      ${selectField({ id: 'kit-size', label: 'Egg size', placeholder: 'Choose a size', options: [], hint: 'Filled from the live catalog below.' })}
      ${passwordField({ id: 'kit-password', label: 'Password', autocomplete: 'new-password', hint: 'At least 8 characters.' })}
      ${textField({ id: 'kit-error', label: 'Field with an error', value: 'abc', error: 'Enter a whole number of trays.' })}
      <div class="ui-row">${button({ label: 'Check form', type: 'submit' })}${button({ label: 'Reset', type: 'reset', variant: 'secondary' })}</div>
    </form></section>

  <section aria-labelledby="k-badges"><h2 id="k-badges">Status badges</h2><p>Text is always shown; colour only supports it.</p>
    <div class="ui-row">${['Pending', 'Confirmed', 'Completed', 'Rejected'].map(s => statusBadge(s)).join('')}${statusBadge('Walk-in')}${statusBadge('Online')}${[0, 2, 6].map(n => stockBadge(availability(n))).join('')}${badge('Read-only sample', { tone: 'neutral', dot: false })}</div></section>

  <section aria-labelledby="k-cards"><h2 id="k-cards">Cards and stat cards</h2><p>Stat values come from the live public catalog.</p>
    <div class="ui-stack"><div class="ui-stat-grid" id="kit-stats">${skeleton({ variant: 'text', count: 2, label: 'Loading catalog figures…' })}</div>
    <div class="kit-grid">${card({ title: 'Card title', subtitle: 'Optional subtitle', body: '<p>Cards hold forms, tables and summaries. Body content is regular page markup.</p>', footer: button({ label: 'Card action', size: 'sm', variant: 'secondary' }) })}${card({ title: 'Card without footer', body: '<p>Uses the same border, radius and shadow tokens.</p>' })}</div></div></section>

  <section aria-labelledby="k-products"><h2 id="k-products">Product cards with tray stepper</h2><p>Live catalog. Available (4+ trays), Low stock (1–3) and Sold out (0, dimmed and disabled). The stepper is capped at the trays available.</p>
    <div id="kit-products">${skeleton({ variant: 'cards', count: 4, label: 'Loading egg sizes…' })}</div></section>

  <section aria-labelledby="k-table"><h2 id="k-table">Tabs and table</h2><p>Arrow keys move between tabs. The table scrolls sideways inside its frame on narrow screens.</p>
    <div id="kit-table">${skeleton({ variant: 'table', count: 4, label: 'Loading table…' })}</div></section>

  <section aria-labelledby="k-alerts"><h2 id="k-alerts">Alerts</h2><p>In-page messages. Dismissible alerts stay until closed.</p>
    <div class="ui-stack">${alert({ tone: 'info', title: 'Information', body: 'Neutral guidance for the current page.' })}${alert({ tone: 'success', title: 'Saved', body: 'A confirmation that stays on the page.', dismissible: true })}${alert({ tone: 'warning', title: 'Check before continuing', body: ['First thing to review.', 'Second thing to review.'] })}${alert({ tone: 'danger', title: 'Something went wrong', body: 'Errors stay visible until they are dismissed or fixed.', dismissible: true })}</div></section>

  <section aria-labelledby="k-feedback"><h2 id="k-feedback">Toasts and confirmation dialog</h2><p>Success and info toasts close after 5 seconds (paused while hovered or focused). Warning and error toasts stay until dismissed. Repeating a message does not stack it.</p>
    <div class="ui-row">${button({ label: 'Success toast', variant: 'secondary', attrs: { 'data-kit-toast': 'success' } })}${button({ label: 'Info toast', variant: 'secondary', attrs: { 'data-kit-toast': 'info' } })}${button({ label: 'Warning toast', variant: 'secondary', attrs: { 'data-kit-toast': 'warning' } })}${button({ label: 'Error toast', variant: 'secondary', attrs: { 'data-kit-toast': 'danger' } })}</div>
    <div class="ui-row" style="margin-top:12px">${button({ label: 'Open confirmation', attrs: { 'data-kit-dialog': 'primary' } })}${button({ label: 'Open danger confirmation', variant: 'danger', attrs: { 'data-kit-dialog': 'danger' } })}<span class="ui-hint" id="kit-dialog-result" role="status"></span></div></section>

  <section aria-labelledby="k-empty"><h2 id="k-empty">Empty state and loading skeleton</h2>
    <div class="kit-grid">${card({ body: emptyState({ title: 'No orders yet', body: 'Orders appear here after they are placed.', action: button({ label: 'Browse eggs', variant: 'secondary', size: 'sm' }) }) })}${card({ body: skeleton({ variant: 'text', count: 4 }) })}</div></section>
</main>`;

// ---- Live catalog examples ---------------------------------------------------------------
async function loadCatalog() {
  const stats = root.querySelector('#kit-stats'), products = root.querySelector('#kit-products'), tableHost = root.querySelector('#kit-table');
  let rows;
  try { rows = await fetchCatalog(); }
  catch (error) {
    const retry = button({ label: 'Try again', variant: 'secondary', size: 'sm', attrs: { 'data-kit-retry': true } });
    const message = alert({ tone: 'danger', title: 'Catalog unavailable', body: [error.message, 'Start the backend (npm.cmd start --prefix backend) to see live examples.'] });
    stats.innerHTML = ''; products.innerHTML = message + `<p style="margin-top:12px">${retry}</p>`;
    tableHost.innerHTML = emptyState({ title: 'No catalog data', body: 'The table example needs the backend running.' });
    return;
  }
  const states = rows.map(row => ({ row, stock: availability(row.trays_available) }));
  const count = kind => states.filter(s => s.stock.kind === kind).length;
  const trays = states.reduce((sum, s) => sum + s.stock.count, 0);
  stats.innerHTML = statCard({ label: 'Egg sizes listed', value: formatQuantity(rows.length), tone: 'primary' }) +
    statCard({ label: 'Full trays available', value: formatQuantity(trays), hint: 'All sizes, 30 eggs per tray', tone: 'success' }) +
    statCard({ label: 'Low stock sizes', value: formatQuantity(count('low')), hint: '1–3 trays left', tone: 'warning' }) +
    statCard({ label: 'Sold out sizes', value: formatQuantity(count('out')), tone: 'danger' });

  products.innerHTML = rows.length ? `<ul class="ui-product-grid">${states.map(({ row, stock }) => productCard({
    tag: 'li', name: row.size_name, pricePerEgg: formatPeso(row.unit_price), pricePerTray: formatPeso(row.tray_price), stock,
    control: stepper({ id: `kit-qty-${row.size_id}`, label: 'Trays', max: Math.min(stock.count, 1000), disabled: stock.kind === 'out', attrs: { 'data-kit-qty': true } }),
  })).join('')}</ul>` : emptyState({ title: 'No egg sizes listed', body: 'The catalog is empty.' });

  const sizeSelect = root.querySelector('#kit-size');
  sizeSelect.insertAdjacentHTML('beforeend', rows.map(r => `<option value="${esc(r.size_id)}">${esc(r.size_name)}</option>`).join(''));

  const columns = [{ label: 'Egg size' }, { label: 'Price per egg', numeric: true }, { label: 'Price per tray', numeric: true }, { label: 'Full trays', numeric: true }, { label: 'Availability' }];
  const tableFor = list => table({ caption: 'Egg sizes and availability', columns, rows: list.map(({ row, stock }) => [esc(row.size_name), esc(formatPeso(row.unit_price)), esc(formatPeso(row.tray_price)), esc(formatQuantity(stock.count)), stockBadge(stock)]),
    empty: emptyState({ title: 'No sizes in this group', body: 'Choose another tab.' }) });
  const groups = [['all', 'All', () => true], ['available', 'Available', s => s.stock.kind === 'available'], ['low', 'Low stock', s => s.stock.kind === 'low'], ['out', 'Sold out', s => s.stock.kind === 'out']];
  tableHost.innerHTML = tabs({ label: 'Filter egg sizes', items: groups.map(([id, label, test]) => { const list = states.filter(test); return { id, label, count: list.length, panel: tableFor(list) }; }) });
}

root.addEventListener('submit', event => {
  if (event.target.id !== 'kit-form') return;
  event.preventDefault();
  const email = event.target.elements.email;
  const valid = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email.value.trim());
  setFieldError(email, valid ? '' : 'Enter an email address, for example name@example.com.');
  if (valid) toast('The form passed its checks. Nothing was sent.', { tone: 'success', title: 'Form check' });
  else email.focus();
});
root.addEventListener('reset', event => { if (event.target.id === 'kit-form') setFieldError(event.target.elements.email, ''); });
root.addEventListener('input', event => {
  if (!event.target.matches('[data-kit-qty]')) return;
  event.target.closest('.ui-product')?.classList.toggle('is-selected', Number(event.target.value) > 0);
});
root.addEventListener('click', async event => {
  const toastButton = event.target.closest('[data-kit-toast]');
  if (toastButton) {
    const tone = toastButton.dataset.kitToast;
    const text = { success: ['Saved', 'Example success message.'], info: ['For your information', 'Example information message.'], warning: ['Check this', 'Example warning. It stays until dismissed.'], danger: ['Could not save', 'Example error. It stays until dismissed.'] }[tone];
    toast(text[1], { tone, title: text[0] });
    return;
  }
  const dialogButton = event.target.closest('[data-kit-dialog]');
  if (dialogButton) {
    const danger = dialogButton.dataset.kitDialog === 'danger';
    const ok = await confirmDialog(danger
      ? { title: 'Delete this example?', message: ['This only demonstrates the dialog. Nothing is deleted.'], confirmLabel: 'Delete', tone: 'danger' }
      : { title: 'Confirm this example?', message: 'Press Confirm or Cancel. Escape also cancels.', confirmLabel: 'Confirm' });
    root.querySelector('#kit-dialog-result').textContent = ok ? 'Result: confirmed.' : 'Result: cancelled.';
    return;
  }
  if (event.target.closest('[data-kit-retry]')) void loadCatalog();
});
void loadCatalog();
