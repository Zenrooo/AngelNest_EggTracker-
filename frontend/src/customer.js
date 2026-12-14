// Customer ordering page (/customer.html): sign-in screens, then the storefront with tray
// steppers, the order panel (sticky on desktop, bottom sheet on mobile), the confirmation
// panel and My orders. Uses only the new design system (style.css is not loaded here).
import './tokens.css';
import './components.css';
import './auth.css';
import './order-card.css';
import './shop.css';
import { api, supabase, signInMessage } from './api.js';
import { callbackOrigin } from './callback-config.js';
import { storefrontCallback as callback } from './registration-callback.js';
import { escapeHtml as esc, formatPeso, formatCentavos, toCentavos } from './ui.js';
import { TRAY_SIZE, wholeTrays, availability } from './store-catalog.js';
import { brand, pageTitle } from './config/brand.js';
import { alert as uiAlert, button, emptyState, icon, passwordField, productCard as productTile, statusBadge, stepper, textField, loadBrandFonts } from './components.js';
import { authLayout, authMessage, friendlyAuthError, EMAIL_NOT_VERIFIED, liveValidation, validateForm, ORDERING_POINTS, signupProgress } from './auth-layout.js';
import { mountSiteHeader, siteFooter, siteHeader } from './site-header.js';
import { ORDER_STATUS, orderCard } from './order-card.js';

loadBrandFonts();
const root = document.querySelector('#customer-app');
let sessionGeneration = 0;
let products = [], orders = [], cart = {}, customer = null, busy = false, message = '', messageKind = 'error', draftNotes = '';
let catalogBusy = false, ordersBusy = false;
// pendingEmail: shown on the "Verify email" step and kept when switching between auth screens.
// setupJustFinished: show the last signup step ("Start ordering") on the storefront.
let pendingEmail = '', setupJustFinished = false;
// cartOpen: the mobile order sheet is expanded. lastOrder: the order just placed, shown in the
// confirmation panel until the customer starts a new order.
let cartOpen = false, lastOrder = null;
const MOBILE_CART = '(max-width: 900px)';
const money = value => formatPeso(value);
// Sets a button's text without removing its icon (buttons from components.js wrap text in a span).
const setLabel = (btn, text) => { if (!btn) return; const span = btn.querySelector('span'); if (span) span.textContent = text; else btn.textContent = text; };
// Order status wording lives in order-card.js (shared with My Account).
const statusInfo = ORDER_STATUS;
function signupError(error) {
  if (error?.status === 429 || error?.code === 'over_email_send_rate_limit') return 'Too many sign-up emails were sent recently. Wait a while and try again.';
  if (error?.code === 'weak_password') return 'That password is too weak. Use at least 8 characters with letters and numbers.';
  if (error?.code === 'signup_disabled') return 'New customer sign-ups are currently closed. Contact the farm.';
  if (error?.code === 'email_address_invalid') return 'Enter a valid email address.';
  const friendly = friendlyAuthError(error, '');
  if (friendly) return friendly;
  if (!error?.status) return "Can't reach the sign-up service. Check your connection and try again.";
  return 'Sign-up could not be completed. Please try again.';
}

const request = (path, options) => api('/customer' + path, options);
// "My Orders" links from the public site arrive as /customer.html#orders: show that section once loaded.
let pendingOrdersLink = location.hash === '#orders';
function revealOrdersLink() {
  if (!pendingOrdersLink) return;
  pendingOrdersLink = false;
  const heading = root.querySelector('#orders-title');
  heading?.scrollIntoView({ block: 'start' });
  heading?.focus({ preventScroll: true });
}
// "Order" on a homepage card links to /customer.html?add=<size>: add one tray of that size once
// the storefront has loaded (after sign-in if needed), then drop the parameter from the address.
const addParam = new URLSearchParams(location.search).get('add');
let pendingAdd = addParam && /^[\w-]{1,32}$/.test(addParam) ? addParam : null;
function applyPendingAdd() {
  if (!pendingAdd) return;
  const size = pendingAdd;
  pendingAdd = null;
  history.replaceState(null, '', location.pathname + location.hash);
  const product = products.find(p => p.size_id === size);
  if (!product) return;
  if (availability(product.available_trays).kind === 'out') {
    notify('page', 'warning', `${product.size_name} eggs are sold out right now`, 'Choose another available size below.');
    return;
  }
  if (!wholeTrays(cart[size])) { cart[size] = 1; lastOrder = null; shell(); }
  const input = root.querySelector(`#qty-${CSS.escape(size)}`);
  input?.scrollIntoView({ block: 'center' });
  input?.focus({ preventScroll: true });
  announce('status', `1 tray of ${product.size_name} eggs is in your order. Use plus or minus to change it.`);
}
function afterPortalLoad() {
  revealOrdersLink();
  applyPendingAdd();
}
function clearCustomer(){
  sessionGeneration++;
  customer=null; orders=[]; products=[]; cart={}; message=''; messageKind='error'; draftNotes='';
  setupJustFinished=false; pendingEmail=''; lastOrder=null; cartOpen=false;
  notices.page=null; notices.order=null; notices.orders=null;
}
function customerError(error){
  if(error.code==='EMPLOYEE_ACCOUNT')return 'This is a staff account. Use Staff sign in instead.';
  if(error.code==='EMAIL_UNCONFIRMED')return 'Email not verified yet — check your inbox for the confirmation link, then come back to finish your profile.';
  return error.message;
}

// Updates the message on the current auth screen without re-rendering it (typed values stay).
function setMessage(text, type = 'status') {
  message = text;
  messageKind = type;
  const el = root.querySelector('[data-message]');
  if (el) el.innerHTML = authMessage(type, text);
  if (text) announce(type, text);
}

// ---- In-page notices -------------------------------------------------------------------------
// Banners: "page" (availability, order-status updates on load), "order" (placing an order),
// "orders" (Check for updates in My orders).
// Banners stay until dismissed or replaced. Screen readers hear each NEW notice once, through
// live regions that live outside the re-rendered portal, so re-rendering never repeats it.
const notices = { page: null, order: null, orders: null };
const announcers = (() => {
  const make = attrs => { const el = document.createElement('div'); el.className = 'ui-sr-only'; for (const [k, v] of Object.entries(attrs)) el.setAttribute(k, v); document.body.append(el); return el; };
  return { polite: make({ role: 'status', 'aria-live': 'polite' }), assertive: make({ role: 'alert', 'aria-live': 'assertive' }) };
})();
function announce(kind, text) {
  const el = kind === 'error' || kind === 'warning' ? announcers.assertive : announcers.polite;
  el.textContent = '';
  setTimeout(() => { el.textContent = text; }, 60);
}
function notify(where, kind, title, body = []) {
  const lines = [].concat(body).filter(Boolean);
  const key = kind + '|' + title + '|' + lines.join('|');
  const repeat = notices[where]?.key === key;
  notices[where] = { kind, title, lines, key };
  paintNotice(where);
  if (!repeat) announce(kind, [title, ...lines].join(' '));
}
function paintNotice(where) {
  const host = root.querySelector(`[data-notice="${where}"]`);
  if (!host) return;
  const n = notices[where];
  host.hidden = !n;
  if (!n) { host.innerHTML = ''; return; }
  const tone = { error: 'danger', warning: 'warning', success: 'success' }[n.kind] || 'info';
  const iconName = { danger: 'error', warning: 'alert', success: 'check', info: 'info' }[tone];
  const body = n.lines.length === 1 ? `<p>${esc(n.lines[0])}</p>` : n.lines.length ? `<ul>${n.lines.map(line => `<li>${esc(line)}</li>`).join('')}</ul>` : '';
  host.innerHTML = `<div class="ui-alert ui-alert--${tone}">${icon(iconName, { className: 'ui-icon ui-alert__icon' })}<div class="ui-alert__content"><strong class="ui-alert__title">${esc(n.title)}</strong>${body}</div><button type="button" class="ui-alert__close" data-dismiss-notice="${where}">Dismiss<span class="ui-sr-only"> message</span></button></div>`;
}
function showNoticeOnScreen(where) {
  const host = root.querySelector(`[data-notice="${where}"]`);
  if (host && !host.hidden) host.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
}

// Customer auth screens. mode: login | register | verify | profile.
// Signup progress: register = step 1, verify = step 2, profile = step 3 (step 4 shows on the
// storefront after the profile is saved). The Supabase calls live in the submit handler below.
function authView(mode = 'login', focusTitle = false) {
  loadBrandFonts();
  const messageBox = `<div class="auth-message" data-message>${authMessage(messageKind, message)}</div>`;
  const submit = label => button({ label, type: 'submit', block: true, disabled: busy });
  const switchTo = (target, label) => `<button type="button" class="auth__link-btn" data-switch="${target}">${esc(label)}</button>`;
  const staffLink = '<p>Farm staff? <a href="/index.html">Staff sign in</a></p>';
  const emailField = () => textField({ id: 'customer-email', name: 'email', label: 'Email', type: 'email', value: pendingEmail, attrs: { required: true, autocomplete: 'email', maxlength: 254, 'data-validate': 'email' } });
  const form = (fields, label) => `<form id="customer-auth-form" class="auth-form" data-mode="${mode}" novalidate>${fields}${submit(label)}</form>`;
  let view;
  if (mode === 'profile') {
    view = {
      title: 'Finish your customer profile', step: 3,
      lead: 'Add your name and mobile number so the farm can contact you about your orders.',
      body: messageBox + form(
        textField({ id: 'customer-name', name: 'customer_name', label: 'Full name', attrs: { required: true, maxlength: 50, autocomplete: 'name', 'data-validate': 'name' } })
        + textField({ id: 'customer-phone', name: 'contact_no', label: 'Mobile number', type: 'tel', hint: '11 digits starting with 09, for example 09171234567.', attrs: { required: true, inputmode: 'numeric', maxlength: 11, autocomplete: 'tel', 'data-validate': 'phone' } }),
        'Save profile'),
      footer: '<p>Signed in with the wrong account? <button type="button" class="auth__link-btn" data-action="signout">Sign out</button></p>',
    };
  } else if (mode === 'verify') {
    view = {
      title: 'Check your email', step: 2,
      body: messageBox
        + `<p class="auth__note">Check your email for confirmation. The link was sent to ${pendingEmail ? `<span class="auth__email">${esc(pendingEmail)}</span>` : 'the address you signed up with'}.</p>`
        + '<ul class="auth__note-list"><li>Open the link on this device. It brings you back here to complete your profile.</li><li>No email after a few minutes? Check your spam or promotions folder.</li><li>Already confirmed? Sign in to continue.</li></ul>'
        + `<div class="auth__actions">${button({ label: 'Sign in', variant: 'secondary', block: true, attrs: { 'data-switch': 'login' } })}</div>`,
      footer: `<p>Used the wrong email address? ${switchTo('register', 'Create the account again')}</p>`,
    };
  } else if (mode === 'register') {
    view = {
      title: 'Create your account', step: 1,
      lead: 'Next you will confirm your email, then add your name and mobile number.',
      body: messageBox + form(
        emailField()
        + passwordField({ id: 'customer-password', name: 'password', label: 'Password', autocomplete: 'new-password', hint: 'At least 8 characters.', required: false, attrs: { required: true, minlength: 8, 'data-validate': 'new-password' } })
        + passwordField({ id: 'customer-confirm', name: 'confirmation', label: 'Confirm password', autocomplete: 'new-password', required: false, attrs: { required: true, minlength: 8, 'data-validate': 'match:customer-password' } }),
        'Create account'),
      footer: `<p>Already have an account? ${switchTo('login', 'Sign in')}</p>${staffLink}`,
    };
  } else {
    view = {
      title: 'Customer sign in',
      lead: 'Sign in to order eggs and follow your orders.',
      body: messageBox + form(
        emailField()
        + passwordField({ id: 'customer-password', name: 'password', label: 'Password', autocomplete: 'current-password', required: false, attrs: { required: true, 'data-validate': 'password' } }),
        'Sign in')
        + '<p class="auth__row"><a href="/recovery.html?for=customer">Forgot password?</a></p>',
      footer: `<p>New to ${esc(brand.name)}? ${switchTo('register', 'Create an account')}</p>${staffLink}`,
    };
  }
  document.title = pageTitle(view.title);
  root.innerHTML = authLayout({ ...view, titleId: 'portal-title', points: ORDERING_POINTS });
  liveValidation(root);
  if (message) announce(messageKind, message);
  if (focusTitle) root.querySelector('#portal-title')?.focus();
}

// ---- Storefront ------------------------------------------------------------------------------
// Product card: a −/+ tray stepper capped at the full trays available, disabled when sold out.
// A card with trays in the order gets the selected outline and an "In your order" label.
function productCard(p) {
  const stock = availability(p.available_trays);
  const id = p.size_id, out = stock.kind === 'out';
  const qty = out ? 0 : Math.min(wholeTrays(cart[id]), stock.count);
  const control = stepper({ id: `qty-${id}`, label: 'Trays to order', srLabel: `${p.size_name} trays to order`, value: qty, min: 0, max: Math.min(1000, stock.count), disabled: out, describedBy: `hint-${id}`, attrs: { 'data-cart-size': id } })
    + `<p class="shop-qty-hint" id="hint-${esc(id)}" data-qty-hint="${esc(id)}">${out ? 'Not available to order right now.' : ''}</p>`
    + `<p class="shop-in-order" data-in-order="${esc(id)}"${qty ? '' : ' hidden'}>${icon('check')}<span>In your order</span></p>`;
  return productTile({ tag: 'li', name: p.size_name, pricePerTray: formatCentavos(toCentavos(p.unit_price) * BigInt(TRAY_SIZE)), pricePerEgg: money(p.unit_price), stock, control, selected: qty > 0 });
}
// The site header and footer are rendered once; refreshes only replace the main content, so the
// header keeps its menus and listeners.
function shell() {
  document.title = pageTitle('Order eggs');
  let main = root.querySelector('[data-shop-main]');
  if (!main) {
    const account = { state: 'customer', name: customer.customer_name };
    root.innerHTML = `<div class="shop-page" data-shop-page>${siteHeader({ account })}<main id="main-content" tabindex="-1" data-shop-main></main>${siteFooter({ signedIn: true })}</div>`;
    mountSiteHeader(root.querySelector('[data-shop-page]'), { account, onSignOut: signOutCustomer });
    main = root.querySelector('[data-shop-main]');
  }
  main.innerHTML = shopMain();
  paintNotice('page');
  paintNotice('order');
  paintNotice('orders');
}
function shopMain() {
  const refresh = button({ label: catalogBusy ? 'Refreshing…' : 'Refresh availability', variant: 'secondary', size: 'sm', iconName: 'refresh', disabled: catalogBusy, attrs: { 'data-action': 'refresh-catalog' } });
  const grid = products.length
    ? `<ul class="ui-product-grid shop__grid" role="list">${products.map(productCard).join('')}</ul>`
    : emptyState({ title: 'No egg sizes are listed yet', body: 'Please check back later.' });
  const history = orders.length
    ? `<ul class="order-cards" role="list">${orders.map(order => orderCard(order)).join('')}</ul>`
    : emptyState({ title: 'No orders yet', body: 'Orders you place appear here with their status.' });
  return `<div class="shop">
  <div class="shop__intro"><h1>Order fresh eggs</h1><p class="shop__lead">Choose full trays of ${TRAY_SIZE} eggs. The farm confirms every order before it is completed.</p></div>
  ${setupJustFinished ? `<div class="shop__setup">${signupProgress(4)}</div>` : ''}
  <div class="shop-notice" data-notice="page" hidden></div>
  <div class="shop__layout">
    <section class="shop__products" id="shop" aria-labelledby="eggs-title">
      <div class="shop__head"><div><h2 id="eggs-title" tabindex="-1">Available eggs</h2><p class="shop__sub">Only full trays can be ordered. Use − and + to choose how many trays you want.</p></div>${refresh}</div>
      ${grid}
    </section>
    <aside class="shop-cart${cartOpen ? ' is-open' : ''}" aria-labelledby="order-title" data-cart>${cartPanel()}</aside>
  </div>
  <section class="shop__orders" id="orders" aria-labelledby="orders-title">
    <div class="shop__head"><div><h2 id="orders-title" tabindex="-1">My orders</h2><p class="shop__sub">Your recent orders and where each one stands.</p></div>${button({ label: 'Check for updates', variant: 'secondary', size: 'sm', iconName: 'refresh', attrs: { 'data-action': 'refresh-orders' } })}</div>
    <div class="shop-notice" data-notice="orders" hidden></div>
    ${history}
  </section>
</div>`;
}

// ---- Order panel -----------------------------------------------------------------------------
// Each line: size × trays (eggs) × unit price. Prices here are estimates; the server recalculates
// them and checks stock when the order is placed.
function cartLines() {
  return products
    .filter(p => wholeTrays(cart[p.size_id]) > 0 && availability(p.available_trays).kind !== 'out')
    .map(p => {
      const trays = wholeTrays(cart[p.size_id]);
      return { p, trays, eggs: trays * TRAY_SIZE, line: toCentavos(p.unit_price) * BigInt(TRAY_SIZE) * BigInt(trays) };
    });
}
function cartSummary() {
  const lines = cartLines();
  if (!lines.length) return '<p class="shop-cart__empty">Your order is empty. Use + on an available egg size to add trays.</p>';
  const total = lines.reduce((sum, l) => sum + l.line, 0n);
  return `<ul class="shop-cart__lines">${lines.map(l => `<li class="shop-cart__line"><div><strong>${esc(l.p.size_name)}</strong><span class="shop-cart__calc">${l.trays} tray${l.trays === 1 ? '' : 's'} (${l.eggs} eggs) × ${money(l.p.unit_price)} per egg</span></div><strong class="shop-cart__amount">${formatCentavos(l.line)}</strong></li>`).join('')}</ul>`
    + `<div class="shop-cart__total"><span>Estimated total</span><strong>${formatCentavos(total)}</strong></div><p class="shop-cart__disclaimer">Estimated total, final total confirmed by the farm.</p>`;
}
// Collapsed mobile sheet: a summary bar ("2 trays · ₱510.00") that expands the panel.
function cartBarText() {
  const lines = cartLines();
  if (!lines.length) return 'No trays selected';
  const trays = lines.reduce((sum, l) => sum + l.trays, 0);
  return `${trays} tray${trays === 1 ? '' : 's'} · ${formatCentavos(lines.reduce((sum, l) => sum + l.line, 0n))}`;
}
function cartPanel() {
  const bar = `<button class="shop-cart__bar" type="button" aria-expanded="${cartOpen}" aria-controls="cart-body" data-cart-toggle><span class="shop-cart__bar-text"><strong>${lastOrder ? 'Order received' : 'Your order'}</strong><span data-cart-bar>${lastOrder ? esc(lastOrder.order_id) : cartBarText()}</span></span><span class="shop-cart__bar-action"><span data-cart-toggle-label>${cartOpen ? 'Hide' : 'Review'}</span>${icon('chevronDown', { className: 'ui-icon shop-cart__chevron' })}</span></button>`;
  const body = lastOrder ? confirmationHtml() : `<h2 id="order-title" tabindex="-1">Your order</h2>
    <div data-cart-summary>${cartSummary()}</div>
    <form id="place-order-form" class="shop-cart__form">
      <div class="ui-field"><label class="ui-label" for="order-notes">Order notes (optional)</label><textarea class="ui-input shop-cart__notes" id="order-notes" name="notes" maxlength="250" rows="3" aria-describedby="order-notes-hint">${esc(draftNotes)}</textarea><p class="ui-hint" id="order-notes-hint">Pickup or delivery details, preferred schedule, etc.</p></div>
      <div class="shop-notice" data-notice="order" hidden></div>
      ${button({ label: busy ? 'Placing order…' : 'Place order', type: 'submit', block: true, disabled: busy })}
    </form>
    <p class="shop-cart__note">No payment is taken online. The farm confirms your order first, then you arrange payment and pickup or delivery directly with the farm. Stock is checked again before the order is completed.</p>`;
  return `${bar}<div class="shop-cart__body" id="cart-body">${body}</div>`;
}
// Shown in the order panel right after an order is placed.
function confirmationHtml() {
  const o = lastOrder;
  return `<div class="shop-confirm">
    <p class="shop-confirm__mark" aria-hidden="true">${icon('check')}</p>
    <h2 id="order-title" tabindex="-1">Order received</h2>
    <dl class="shop-confirm__facts">
      <div><dt>Order number</dt><dd>${esc(o.order_id)}</dd></div>
      <div><dt>Estimated total</dt><dd>${money(o.total_amount)}</dd></div>
      <div><dt>Status</dt><dd>${statusBadge(o.status)}</dd></div>
    </dl>
    <p class="shop-confirm__next"><strong>What happens next:</strong> the farm reviews your order, confirms it, then contacts you to arrange payment and pickup.</p>
    <p class="shop-cart__note">No payment has been taken.</p>
    ${o.refreshed ? '' : uiAlert({ tone: 'warning', body: 'Availability could not be refreshed. Use "Refresh availability" to see the latest stock.' })}
    <div class="shop-confirm__actions">${button({ label: 'View My Orders', href: '#orders', block: true, attrs: { 'data-action': 'view-orders' } })}${button({ label: 'Start a new order', variant: 'secondary', block: true, attrs: { 'data-action': 'new-order' } })}</div>
  </div>`;
}
function repaintCartPanel() {
  const aside = root.querySelector('[data-cart]');
  if (!aside) return;
  aside.classList.toggle('is-open', cartOpen);
  aside.innerHTML = cartPanel();
  paintNotice('order');
}
function setCartOpen(open, { focus = false } = {}) {
  cartOpen = open;
  const aside = root.querySelector('[data-cart]');
  if (!aside) return;
  aside.classList.toggle('is-open', open);
  const toggle = aside.querySelector('[data-cart-toggle]');
  toggle?.setAttribute('aria-expanded', String(open));
  const label = aside.querySelector('[data-cart-toggle-label]');
  if (label) label.textContent = open ? 'Hide' : 'Review';
  if (focus) toggle?.focus();
}
// Updates the order lines, the mobile summary bar and the card's selected state in place, so the
// stepper being used keeps focus.
function paintCart() {
  if (lastOrder) { lastOrder = null; repaintCartPanel(); }
  const summary = root.querySelector('[data-cart-summary]');
  if (summary) summary.innerHTML = cartSummary();
  const bar = root.querySelector('[data-cart-bar]');
  if (bar) bar.textContent = cartBarText();
  for (const product of products) {
    const selected = wholeTrays(cart[product.size_id]) > 0;
    const label = root.querySelector(`[data-in-order="${CSS.escape(product.size_id)}"]`);
    if (label) { label.hidden = !selected; label.closest('.ui-product')?.classList.toggle('is-selected', selected); }
  }
}
async function signOutCustomer() {
  const { error } = await supabase.auth.signOut({ scope: 'local' });
  if (error) throw error;
  clearCustomer();
  authView('login', true);
}
// Keep the cart within the latest whole-tray stock. Valid selections are kept; returns what changed.
function reconcileCart() {
  const changes = [];
  for (const [size, value] of Object.entries(cart)) {
    const product = products.find(p => p.size_id === size);
    const wanted = wholeTrays(value);
    const stock = availability(product?.available_trays);
    if (!wanted) { delete cart[size]; continue; }
    if (!product || stock.kind === 'out') {
      delete cart[size];
      changes.push(`${product ? product.size_name + ' eggs are' : 'One egg size is'} currently sold out. Please choose another available size.`);
    } else if (wanted > stock.count) {
      cart[size] = stock.count;
      changes.push(`Only ${stock.count} tray${stock.count === 1 ? '' : 's'} of ${product.size_name} eggs ${stock.count === 1 ? 'is' : 'are'} left, so your order now has ${stock.count}.`);
    } else cart[size] = wanted;
  }
  return changes;
}
// Order status changes seen since the last load in this browser tab.
function statusUpdates() {
  const key = 'eggtrack-order-status:' + customer.customer_id;
  let known = null;
  try { known = JSON.parse(sessionStorage.getItem(key) || 'null'); } catch { known = null; }
  try { sessionStorage.setItem(key, JSON.stringify(Object.fromEntries(orders.map(o => [o.order_id, o.status])))); } catch { /* Updates are still shown on each order. */ }
  if (!known || typeof known !== 'object') return [];
  return orders.filter(o => known[o.order_id] && known[o.order_id] !== o.status && statusInfo[o.status])
    .map(o => ({ kind: o.status === 'Rejected' ? 'warning' : 'success', text: `${o.order_id}: ${statusInfo[o.status].text}` }));
}
function showStatusUpdates(updates, where = 'page') {
  if (!updates.length) return false;
  notify(where, updates.some(u => u.kind === 'warning') ? 'warning' : 'success', updates.length === 1 ? 'Order update' : 'Order updates', updates.map(u => u.text));
  return true;
}

async function loadPortal() {
  const generation=sessionGeneration;
  const [catalog, history, profile] = await Promise.all([
    request('/catalog'),
    request('/orders'),
    request('/me'),
  ]);
  if(generation!==sessionGeneration)return null;
  products = catalog.products;
  orders = history.orders;
  customer = profile.customer;
  const cartChanges = reconcileCart();
  const updates = statusUpdates();
  shell();
  return { cartChanges, updates };
}

async function refreshCatalog() {
  if (catalogBusy || !customer) return;
  catalogBusy = true;
  const button = root.querySelector('[data-action="refresh-catalog"]');
  if (button) { button.disabled = true; setLabel(button, 'Refreshing…'); }
  const generation = sessionGeneration;
  try {
    const catalog = await request('/catalog');
    if (generation !== sessionGeneration) return;
    products = catalog.products;
    const changes = reconcileCart();
    catalogBusy = false;
    shell();
    const time = new Date().toLocaleTimeString([], { hour: 'numeric', minute: '2-digit' });
    notify('page', 'status', 'Availability updated', `Showing full trays available as of ${time}.`);
    if (changes.length) notify('order', 'warning', 'Your order was updated to match current stock', changes);
    root.querySelector('[data-action="refresh-catalog"]')?.focus();
  } catch (error) {
    if (generation !== sessionGeneration || error.status === 401) return;
    notify('page', 'error', "Couldn't refresh availability", customerError(error));
  } finally {
    catalogBusy = false;
    const current = root.querySelector('[data-action="refresh-catalog"]');
    if (current) { current.disabled = false; setLabel(current, 'Refresh availability'); }
  }
}
async function refreshOrders(button) {
  if (busy || ordersBusy || !customer) return;
  ordersBusy = true;
  button.disabled = true; setLabel(button, 'Checking…');
  try {
    const result = await loadPortal();
    if (!result) return;
    if (result.cartChanges.length) notify('order', 'warning', 'Your order was updated to match current stock', result.cartChanges);
    if (!showStatusUpdates(result.updates, 'orders')) notify('orders', 'status', 'Your orders are up to date', 'No status changes since you last checked.');
    root.querySelector('[data-action="refresh-orders"]')?.focus();
  } catch (error) {
    if (error.status === 401) return;
    notify('orders', 'error', "Couldn't check your orders", customerError(error));
  } finally {
    ordersBusy = false;
    const current = root.querySelector('[data-action="refresh-orders"]');
    if (current) { current.disabled = false; setLabel(current, 'Check for updates'); }
  }
}

async function placeOrder(form) {
  if (busy) return;
  const items = products
    .filter(p => wholeTrays(cart[p.size_id]) > 0 && availability(p.available_trays).kind !== 'out')
    .map(p => ({ size_id: p.size_id, trays: Math.min(wholeTrays(cart[p.size_id]), availability(p.available_trays).count) }));
  if (!items.length) {
    notify('order', 'error', 'Your order is empty', 'Choose at least one tray of an available egg size before placing your order.');
    return;
  }
  const notes = String(new FormData(form).get('notes') || '').trim() || null;
  draftNotes = notes || '';
  busy = true;
  const button = form.querySelector('[type="submit"]');
  if (button) { button.disabled = true; setLabel(button, 'Placing order…'); }
  const generation = sessionGeneration;
  try {
    let result;
    try {
      result = await request('/orders', { method: 'POST', body: JSON.stringify({ items, notes }) });
    } catch (error) {
      if (generation !== sessionGeneration || error.status === 401) return;
      if (!error.status || error.status >= 500) {
        // A lost response does not mean the order failed. Show the latest orders instead of inviting a blind retry.
        try { await loadPortal(); } catch { /* Keep the current page. */ }
        busy = false; shell();
        notify('order', 'warning', "We couldn't confirm your order", "We couldn't confirm whether your order was received. Please check My Orders before trying again.");
        showNoticeOnScreen('order');
        return;
      }
      if (error.status === 409) {
        // Stock changed since the page loaded: refresh, keep what is still valid, explain what changed.
        let changes = [];
        try { changes = (await loadPortal())?.cartChanges || []; } catch { /* Keep the current page. */ }
        busy = false; shell();
        notify('order', 'error', 'Not enough stock for your order', changes.length ? [...changes, 'Review your order, then place it again.'] : [error.message, 'Availability has been refreshed. Review your order, then try again.']);
        showNoticeOnScreen('order');
        return;
      }
      if (error.code === 'EMPLOYEE_ACCOUNT') { await supabase.auth.signOut({ scope: 'local' }).catch(() => {}); return; }
      notify('order', 'error', 'Your order was not placed', customerError(error) || 'Something went wrong. Please try again.');
      return;
    }
    const placed = result.order;
    cart = {};
    draftNotes = '';
    let refreshed = true;
    try { await loadPortal(); } catch { refreshed = false; }
    // Confirmation panel replaces the order form until the customer starts a new order.
    lastOrder = { order_id: placed.order_id, total_amount: placed.total_amount, status: placed.status || 'Pending', refreshed };
    notices.order = null;
    busy = false; shell();
    announce('success', `Order ${placed.order_id} received. Status: Pending. What happens next: the farm reviews your order, confirms it, then contacts you to arrange payment and pickup.`);
    const heading = root.querySelector('#order-title');
    heading?.focus({ preventScroll: true });
    heading?.scrollIntoView({ block: 'nearest' });
  } finally {
    busy = false;
    const current = root.querySelector('#place-order-form [type="submit"]');
    if (current) { current.disabled = false; setLabel(current, 'Place order'); }
  }
}

root.addEventListener('submit', async event => {
  const form = event.target;
  if (!['customer-auth-form', 'place-order-form'].includes(form.id)) return;
  event.preventDefault();
  if (form.id === 'place-order-form') { if (supabase) await placeOrder(form); return; }
  if (busy || !supabase) return;
  // Inline messages under each field; the first problem gets focus. Typed values stay.
  if (!validateForm(form)) { setMessage('', messageKind); return; }
  busy = true;
  const submitButton = form.querySelector('[type="submit"]');
  const idleLabel = submitButton?.innerHTML;
  if (submitButton) {
    submitButton.disabled = true;
    submitButton.textContent = 'Please wait…';
  }
  try {
    const data = Object.fromEntries(new FormData(form));
    if (form.dataset.mode === 'profile') {
      await request('/register', {
        method: 'POST',
        body: JSON.stringify({ customer_name: data.customer_name, contact_no: data.contact_no }),
      });
    } else if (form.dataset.mode === 'register') {
      if (data.password.length < 8) throw new Error('Use a password with at least 8 characters.');
      if (data.password !== data.confirmation) throw new Error('The passwords do not match.');
      const { data: created, error } = await supabase.auth.signUp({
        email: data.email.trim(),
        password: data.password,
        options:{emailRedirectTo:callbackOrigin(location.origin,import.meta.env.VITE_APP_ORIGIN,import.meta.env.MODE==='staging')+'/customer.html'},
      });
      if (error) throw new Error(signupError(error));
      if (!created.session) {
        // Step 2: the confirmation link brings the customer back here to finish the profile.
        pendingEmail = data.email.trim();
        message = 'Your account was created.';
        messageKind = 'success';
        busy = false;
        authView('verify', true);
        return;
      }
      message = 'Your account was created. Add your details to start ordering.';
      messageKind = 'success';
      busy = false;
      authView('profile', true);
      return;
    } else {
      const { error } = await supabase.auth.signInWithPassword({
        email: data.email.trim(),
        password: data.password,
      });
      if (error?.code === 'email_not_confirmed') {
        // Signed up but not confirmed yet: show the "Verify email" step instead of a bare error.
        pendingEmail = data.email.trim();
        message = EMAIL_NOT_VERIFIED;
        messageKind = 'warning';
        busy = false;
        authView('verify', true);
        return;
      }
      if (error) throw new Error(friendlyAuthError(error, signInMessage(error)));
      try {
        await request('/me');
      } catch (err) {
        if (err.code === 'CUSTOMER_PROFILE_REQUIRED') {
          message = 'Please finish creating your customer profile.';
          messageKind = 'status';
          busy = false;
          authView('profile', true);
          return;
        }
        if (err.code === 'EMPLOYEE_ACCOUNT') await supabase.auth.signOut({ scope: 'local' }).catch(() => {});
        throw err;
      }
    }
    busy = false;
    if (form.dataset.mode === 'profile') setupJustFinished = true;
    const result = await loadPortal();
    if (result) showStatusUpdates(result.updates);
    afterPortalLoad();
    if (form.dataset.mode === 'profile') notify('page', 'success', 'Your customer profile is ready', 'Choose tray quantities below to place your first order.');
  } catch (error) {
    const text = customerError(error) || 'Something went wrong.';
    const data = supabase ? (await supabase.auth.getSession()).data : {};
    const next = data.session && ['register', 'profile'].includes(form.dataset.mode) ? 'profile' : form.dataset.mode;
    if (next === form.dataset.mode && form.isConnected) {
      // Same screen: show the message without re-rendering, so typed values stay.
      setMessage(text, 'error');
      if (form.dataset.mode === 'login') { form.elements.password.value = ''; form.elements.password.focus(); }
    } else {
      message = text;
      messageKind = 'error';
      authView(next, true);
    }
  } finally {
    busy = false;
    if (submitButton?.isConnected) { submitButton.disabled = false; submitButton.innerHTML = idleLabel; }
    const activeButton=root.querySelector('#customer-auth-form [type="submit"]');
    if(activeButton)activeButton.disabled=false;
  }
});

root.addEventListener('input', event => {
  if (event.target.id === 'order-notes') { draftNotes = event.target.value; return; }
  const size = event.target.dataset.cartSize;
  if (!size) return;
  const product = products.find(p => p.size_id === size);
  if (!product) return;
  const stock = availability(product.available_trays);
  const max = Math.min(1000, stock.count);
  const hint = root.querySelector(`[data-qty-hint="${size}"]`);
  const input = event.target;
  // An empty box while typing counts as 0; "-" and other invalid text also read as empty.
  const value = input.value === '' ? 0 : Number(input.value);
  let trays;
  if (!Number.isFinite(value) || value < 0 || !Number.isInteger(value)) {
    trays = Math.min(wholeTrays(cart[size]), max);
    input.value = trays;
    if (hint) hint.textContent = 'Enter a whole number of trays (0 or more).';
  } else if (value > max) {
    trays = max;
    input.value = trays;
    if (hint) hint.textContent = stock.count ? `Only ${stock.count} tray${stock.count === 1 ? '' : 's'} available, so the quantity was set to ${trays}.` : 'Not available to order right now.';
  } else {
    trays = value;
    if (hint) hint.textContent = '';
  }
  if (trays > 0 && stock.kind !== 'out') cart[size] = trays; else delete cart[size];
  paintCart();
});
root.addEventListener('change', event => {
  if (event.target.dataset.cartSize && event.target.value === '') event.target.value = 0;
});

root.addEventListener('click', async event => {
  const switcher = event.target.closest('[data-switch]');
  if (switcher) {
    const typedEmail = root.querySelector('#customer-email')?.value.trim();
    if (typedEmail) pendingEmail = typedEmail;
    message = '';
    messageKind = 'error';
    authView(switcher.dataset.switch, true);
    return;
  }
  const dismiss = event.target.closest('[data-dismiss-notice]');
  if (dismiss) {
    const where = dismiss.dataset.dismissNotice;
    notices[where] = null;
    paintNotice(where);
    root.querySelector({ order: '#order-title', orders: '#orders-title' }[where] || '#eggs-title')?.focus();
    return;
  }
  if (event.target.closest('[data-action="refresh-catalog"]')) { await refreshCatalog(); return; }
  const ordersButton = event.target.closest('[data-action="refresh-orders"]');
  if (ordersButton) { await refreshOrders(ordersButton); return; }
  // Mobile order sheet: the summary bar expands and collapses the panel.
  if (event.target.closest('[data-cart-toggle]')) { setCartOpen(!cartOpen); return; }
  if (event.target.closest('[data-action="view-orders"]')) {
    event.preventDefault();
    setCartOpen(false);
    const heading = root.querySelector('#orders-title');
    heading?.scrollIntoView({ block: 'start' });
    heading?.focus({ preventScroll: true });
    return;
  }
  if (event.target.closest('[data-action="new-order"]')) {
    lastOrder = null;
    repaintCartPanel();
    root.querySelector('#eggs-title')?.focus();
    return;
  }
  const signout = event.target.closest('[data-action="signout"]');
  if (signout) {
    const {error}=await supabase.auth.signOut({scope:'local'});
    if(error){
      if(customer)notify('page','error','Sign out failed','Please try again.');
      else setMessage('Sign out failed. Please try again.','error');
      return;
    }
    clearCustomer();
    authView('login');
  }
});

// Escape collapses the expanded mobile order sheet and returns focus to its summary bar.
root.addEventListener('keydown', event => {
  if (event.key === 'Escape' && cartOpen && window.matchMedia(MOBILE_CART).matches && event.target.closest?.('[data-cart]')) {
    setCartOpen(false, { focus: true });
  }
});

(async () => {
  if (!supabase) {
    message = 'Authentication is not configured. Contact the farm administrator.';
    authView('login');
    return;
  }
  supabase.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){clearCustomer();authView('login');}});
  // Back/forward can restore this page from memory after the customer signed in or out on
  // another page of the same tab: match what is shown to the stored session (never signs out).
  window.addEventListener('pageshow', async event => {
    if (!event.persisted || busy) return;
    const result = await supabase.auth.getSession().catch(() => null);
    if (!result || result.error) return; // Offline: keep the page as it is.
    if (!result.data.session && customer) { clearCustomer(); authView('login'); }
    else if (result.data.session && !customer) location.reload();
  });
  window.addEventListener('eggtrack:unauthorized',()=>{clearCustomer();message='Your session expired. Sign in again to continue.';messageKind='error';authView('login');});
  try {
    if(callback){
      if(callback.error)throw new Error('This confirmation link is invalid or has expired. If you already confirmed your email, just sign in.');
      const result=callback.tokens?await supabase.auth.setSession(callback.tokens):callback.code?await supabase.auth.exchangeCodeForSession(callback.code):null;
      if(result?.error)throw new Error('Confirmation failed. Sign in again or request a new link.');
    }
    const { data } = await supabase.auth.getSession();
    if (data.session) {
      try {
        await request('/me');
        const result = await loadPortal();
        if (result) showStatusUpdates(result.updates);
        afterPortalLoad();
      } catch (error) {
        if (error.code === 'CUSTOMER_PROFILE_REQUIRED') {
          if (callback) { message = 'Email confirmed. Finish your customer profile to start ordering.'; messageKind = 'success'; }
          authView('profile');
        }
        else {
          if(error.code==='EMPLOYEE_ACCOUNT')await supabase.auth.signOut({ scope: 'local' });
          message = customerError(error);
          authView('login');
        }
      }
    } else {
      authView('login');
    }
  } catch (error) {
    message = error.message;
    authView('login');
  }
})();
