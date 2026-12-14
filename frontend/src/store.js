import './tokens.css';
import './components.css';
import './store.css';
import { escapeHtml as esc, formatPeso } from './ui.js';
import { brand } from './config/brand.js';
import { TRAY_SIZE, availability, fetchCatalog } from './store-catalog.js';
import { alert, badge, brandLogo, button, emptyState, loadBrandFonts, productCard, skeleton } from './components.js';
import { mountSiteHeader, siteFooter, siteHeader } from './site-header.js';

// Public homepage (/), also served at /store.html. Read-only catalog; ordering happens in the
// customer portal (customer.html), staff use /index.html. Uses only the new design system.
document.body.classList.add('ui-base');
// "/" shares index.html (staff green theme-color) with the staff app; use the cream page colour.
document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#fff9f0');
loadBrandFonts();
const root = document.querySelector('#store-app') || document.querySelector('#app');

root.innerHTML = `${siteHeader()}
<main id="main-content" tabindex="-1">
  <section class="home-hero" aria-labelledby="hero-title"><div class="home-wrap home-hero__inner">
    <div class="home-hero__text">
      <p class="home-eyebrow">${esc(brand.name)}</p>
      <h1 id="hero-title">Farm-Fresh Eggs, Ready for Your Table.</h1>
      <p class="home-lead">Browse today’s availability and order by the tray. Every tray holds ${TRAY_SIZE} eggs.</p>
      <div class="ui-row">${button({ label: 'Order Eggs', href: '/customer.html', iconName: 'cart' })}${button({ label: 'See Prices', href: '#shop', variant: 'secondary' })}</div>
    </div>
    <div class="home-hero__art">${brandLogo({ size: 'xl' })}</div>
  </div></section>

  <section class="home-section" id="shop" aria-labelledby="shop-title" tabindex="-1"><div class="home-wrap">
    <div class="home-section__head">
      <div><h2 id="shop-title">Shop eggs</h2><p>Prices per tray of ${TRAY_SIZE} eggs and per egg, with today’s full trays available.</p><p class="ui-hint" data-updated></p></div>
      ${button({ label: 'Refresh availability', variant: 'secondary', size: 'sm', iconName: 'refresh', attrs: { 'data-action': 'refresh' } })}
    </div>
    <p class="ui-sr-only" role="status" data-announce></p>
    <div class="home-catalog-error" data-catalog-error></div>
    <div data-catalog>${skeleton({ variant: 'cards', count: 4, label: 'Loading egg prices…' })}</div>
    <ul class="home-legend" aria-label="What the availability labels mean">
      <li>${badge('Available', { tone: 'success' })} 4 or more full trays</li>
      <li>${badge('Low stock', { tone: 'warning' })} 1 to 3 full trays left</li>
      <li>${badge('Sold out', { tone: 'danger' })} no full trays today</li>
    </ul>
  </div></section>

  <section class="home-section home-section--soft" id="how-to-order" aria-labelledby="how-title" tabindex="-1"><div class="home-wrap">
    <h2 id="how-title">How to order</h2>
    <ol class="home-steps" role="list">
      <li><span class="home-steps__num" aria-hidden="true">1</span><h3>Choose egg sizes</h3><p>Check today’s prices and the full trays available above.</p></li>
      <li><span class="home-steps__num" aria-hidden="true">2</span><h3>Sign in or create an account</h3><p><a href="/signin.html">Sign in</a> with a customer account. New accounts confirm their email address first.</p></li>
      <li><span class="home-steps__num" aria-hidden="true">3</span><h3>Place your order</h3><p>The farm confirms it, then you arrange payment and pickup directly with the farm. There is no online card payment.</p></li>
    </ol>
    ${button({ label: 'Order Eggs', href: '/customer.html', iconName: 'cart' })}
  </div></section>
</main>
${siteFooter()}`;
mountSiteHeader(root);

const catalogHost = root.querySelector('[data-catalog]');
const errorHost = root.querySelector('[data-catalog-error]');
const refresh = root.querySelector('[data-action="refresh"]');
const updated = root.querySelector('[data-updated]');
const announcer = root.querySelector('[data-announce]');
let loading = false, loadedOnce = false;

function card(row) {
  const stock = availability(row.trays_available);
  const action = stock.kind === 'out'
    ? button({ label: 'Sold out', variant: 'secondary', size: 'sm', block: true, disabled: true, srLabel: `${row.size_name} eggs` })
    // ?add= preselects one tray of this size on the ordering page (after sign-in if needed).
    : button({ label: 'Order', href: `/customer.html?add=${encodeURIComponent(row.size_id)}`, size: 'sm', block: true, srLabel: `${row.size_name} eggs` });
  return productCard({ tag: 'li', name: row.size_name, pricePerTray: formatPeso(row.tray_price), pricePerEgg: formatPeso(row.unit_price), stock, control: action });
}
function announce(text) {
  announcer.textContent = '';
  setTimeout(() => { announcer.textContent = text; }, 50);
}
async function load({ userAction = false } = {}) {
  if (loading) return;
  loading = true;
  refresh.disabled = true;
  try {
    const rows = await fetchCatalog();
    errorHost.innerHTML = '';
    catalogHost.innerHTML = rows.length
      ? `<ul class="ui-product-grid" role="list">${rows.map(card).join('')}</ul>`
      : emptyState({ title: 'No egg sizes are listed yet', body: 'Please check back later.' });
    const time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    updated.textContent = `Availability as of ${time}.`;
    if (userAction) announce(`Availability updated at ${time}.`);
    loadedOnce = true;
  } catch (error) {
    // Keep prices already on screen; explain the failed refresh above them.
    const message = alert({ tone: 'danger', title: loadedOnce ? 'Couldn’t refresh availability' : 'Couldn’t load egg prices', body: error.message, live: true });
    if (loadedOnce) errorHost.innerHTML = message;
    else { errorHost.innerHTML = ''; catalogHost.innerHTML = message + `<p class="home-retry">${button({ label: 'Try again', variant: 'secondary', size: 'sm', attrs: { 'data-action': 'retry' } })}</p>`; }
  } finally {
    loading = false;
    refresh.disabled = false;
  }
}
root.addEventListener('click', event => {
  if (event.target.closest('[data-action="refresh"]')) void load({ userAction: true });
  else if (event.target.closest('[data-action="retry"]')) void load({ userAction: true });
});
// Links such as /#shop arrive before the page is rendered; scroll once the section exists.
if (location.hash.length > 1) document.getElementById(location.hash.slice(1))?.scrollIntoView();
void load();
