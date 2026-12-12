import './style.css';
import './store.css';
import { escapeHtml as esc, formatPeso, renderError } from './ui.js';
import { TRAY_SIZE, availability, fetchCatalog } from './store-catalog.js';

const root = document.querySelector('#store-app');
root.innerHTML = `<header class="store-header"><div class="store-inner">
    <span class="brand">EggTrack<small>Golden Nest Poultry Farm</small></span>
    <span class="store-links"><a class="button secondary" href="/customer.html">Customer sign in</a><a class="button secondary" href="/">Staff sign in</a></span></div></header>
  <main class="store-inner" id="main-content">
    <section class="store-hero"><h1>Fresh eggs, sold by the tray</h1>
      <p>See today’s prices and what’s in stock before you visit. One tray holds ${TRAY_SIZE} eggs.</p></section>
    <section aria-labelledby="catalog-title"><div class="store-row"><h2 id="catalog-title">Eggs available</h2>
      <button class="button secondary" type="button" data-action="refresh">Refresh</button></div>
      <div id="catalog" aria-live="polite"></div></section>
    <section class="panel store-how" aria-labelledby="how-title"><h2 id="how-title">How to buy</h2>
      <ol><li>Check which sizes are available above.</li>
        <li>Visit the farm and tell our sales staff the size and number of trays you want.</li>
        <li>Pay at the counter. Your purchase is recorded under your customer name.</li></ol>
      <p class="helper">Online ordering and payment aren’t available yet. Stock shown is the farm’s latest count and can change during the day.</p></section>
  </main>`;

const catalogHost = root.querySelector('#catalog');
let loading = false;
async function load() {
  if (loading) return;
  loading = true;
  catalogHost.innerHTML = '<div class="region-state loading" role="status">Loading eggs…</div>';
  try {
    const rows = await fetchCatalog();
    catalogHost.innerHTML = rows.length ? `<ul class="egg-grid">${rows.map(card).join('')}</ul>`
      : '<p class="empty">No egg sizes are listed yet. Please check back later.</p>';
  } catch (error) {
    renderError(catalogHost, error.message, load);
  } finally { loading = false; }
}
function card(row) {
  const stock = availability(row.trays_available);
  return `<li class="egg-card${stock.kind === 'out' ? ' is-out' : ''}">
    <span class="egg-size" aria-hidden="true">${esc(row.size_id)}</span>
    <h3>${esc(row.size_name)}</h3>
    <p class="egg-price">${formatPeso(row.tray_price)} <span>per tray</span></p>
    <p class="helper">${formatPeso(row.unit_price)} per egg</p>
    <p class="stock stock-${stock.kind}">${esc(stock.label)}</p></li>`;
}
root.querySelector('[data-action="refresh"]').addEventListener('click', load);
load();
