// My Account (/customer-portal): the customer dashboard.
// Sections (switched by #hash, so each one can be linked): Overview · Orders · Purchase History ·
// Profile · Security. Only the signed-in customer's data, from the existing endpoints:
//   GET /api/customer/me      profile + purchase history (bound to the verified identity)
//   GET /api/customer/orders  the customer's orders
// Page entry: account.js (new design styles). main.js also imports this module for its older
// /customer-portal branch, so it must not import CSS.
import { escapeHtml as esc, formatDate, formatPeso, setBusy } from './ui.js';
import { signInMessage } from './api.js';
import { brand, pageTitle } from './config/brand.js';
import { badge, button, emptyState, icon, passwordField, skeleton, statCard, textField, toast, loadBrandFonts } from './components.js';
import { authLayout, authMessage, showAuthMessage, friendlyAuthError, liveValidation, validateForm } from './auth-layout.js';
import { mountSiteHeader, siteFooter, siteHeader } from './site-header.js';
import { ORDER_STATUSES, orderCard } from './order-card.js';
import { TRAY_SIZE } from './store-catalog.js';

const SECTIONS = [
  { id: 'overview', label: 'Overview', icon: 'egg' },
  { id: 'orders', label: 'Orders', icon: 'cart' },
  { id: 'purchases', label: 'Purchase History', icon: 'inbox' },
  { id: 'profile', label: 'Profile', icon: 'user' },
  { id: 'security', label: 'Security', icon: 'lock' },
];
const sectionFromHash = () => SECTIONS.find(s => `#${s.id}` === location.hash)?.id || null;
const saleTypes = { Online: { label: 'Online order', tone: 'primary' }, 'Walk-in': { label: 'Farm sale', tone: 'neutral' } };
// items: [{ size_id, size_name, quantity }] from the purchase-history response (quantity in eggs).
// One line per egg size; trays are shown only when the quantity is a whole number of trays.
function purchaseItems(items) {
  const list = Array.isArray(items) ? items.filter(item => item && Number(item.quantity) > 0) : [];
  if (!list.length) return '<span aria-hidden="true">—</span><span class="ui-sr-only">No item details</span>';
  return `<ul class="acct-items">${list.map(item => {
    const eggs = Number(item.quantity);
    const trays = eggs % TRAY_SIZE === 0 ? ` (${eggs / TRAY_SIZE} ${eggs === TRAY_SIZE ? 'tray' : 'trays'})` : '';
    return `<li><span class="acct-items__size">${esc(item.size_name || item.size_id)}</span> · ${esc(eggs.toLocaleString())} ${eggs === 1 ? 'egg' : 'eggs'}${esc(trays)}</li>`;
  }).join('')}</ul>`;
}
function passwordProblem(error) {
  if (error?.code === 'same_password') return 'Choose a password that is different from your current password.';
  if (error?.code === 'weak_password') return 'That password is too weak. Use at least 8 characters with a mix of letters, numbers and symbols.';
  if (error?.code === 'reauthentication_needed') return 'For security, sign out and sign in again, then change your password.';
  if (error?.status === 429) return 'Too many attempts. Wait a minute and try again.';
  if (!error?.status) return "Can't reach the server. Check your connection and try again.";
  return 'Password update failed. Check the password requirements and try again.';
}

// onExit (optional): called by "Staff sign in" when embedded in the staff app; otherwise it links
// to /index.html. Returns a dispose function.
export function mountCustomerPortal(root, { auth, api, onExit = null }) {
  let disposed = false, busy = false;
  let account = null; // { customer, purchases, limit, orders }
  let section = sectionFromHash() || 'overview';
  let filter = 'all';
  loadBrandFonts();

  // ---- Signed out -------------------------------------------------------------------------
  // Sign-in uses the shared customer auth layout (auth-layout.js).
  function login(message = '') {
    account = null;
    document.title = pageTitle('Customer sign in');
    root.innerHTML = authLayout({
      title: 'Customer sign in',
      lead: 'Sign in to see your orders, purchase history and account details.',
      body: '<div class="auth-message" data-auth-message></div><form id="customer-login" class="auth-form" novalidate>'
        + textField({ id: 'customer-login-email', name: 'email', label: 'Email', type: 'email', attrs: { required: true, autocomplete: 'username', maxlength: 254, 'data-validate': 'email' } })
        + passwordField({ id: 'customer-login-password', name: 'password', label: 'Password', autocomplete: 'current-password', required: false, attrs: { required: true, 'data-validate': 'password' } })
        + button({ label: 'Sign in', type: 'submit', block: true })
        + '</form><p class="auth__row"><a href="/recovery.html?for=customer">Forgot password?</a></p>',
      footer: `<p>New to ${esc(brand.name)}? <a href="/customer.html">Create an account</a></p><p>Farm staff? ${onExit ? '<button type="button" class="auth__link-btn" data-return>Staff sign in</button>' : '<a href="/index.html">Staff sign in</a>'}</p>`,
    });
    const form = root.querySelector('#customer-login'), feedback = root.querySelector('[data-auth-message]');
    if (message) showAuthMessage(feedback, 'error', message);
    root.querySelector('[data-return]')?.addEventListener('click', () => onExit());
    form.onsubmit = async e => {
      e.preventDefault(); e.stopPropagation();
      if (busy) return;
      const data = Object.fromEntries(new FormData(form));
      if (!validateForm(form)) { showAuthMessage(feedback, 'status', ''); return; }
      busy = true;
      const submitButton = form.querySelector('button[type="submit"]');
      setBusy(submitButton, true, 'Signing in…');
      try {
        if (!auth) throw new Error('Sign-in is unavailable. Contact the farm administrator.');
        const { error } = await auth.signInWithPassword({ email: data.email.trim(), password: data.password });
        form.elements.password.value = '';
        if (error) throw new Error(friendlyAuthError(error, signInMessage(error)));
        busy = false;
        await load();
      } catch (error) {
        if (!disposed && form.isConnected) { showAuthMessage(feedback, 'error', error.message); form.elements.password.focus(); }
      } finally {
        if (form.isConnected) form.elements.password.value = '';
        busy = false;
        setBusy(submitButton, false);
      }
    };
  }
  // Signed in with a confirmed email but no customer profile yet: step 3 of the signup flow.
  function finishProfile() {
    account = null;
    document.title = pageTitle('Finish your profile');
    root.innerHTML = authLayout({
      title: 'Finish your profile', step: 3,
      lead: 'Your email is confirmed, but your customer profile is not complete yet.',
      body: `<div class="auth__actions">${button({ label: 'Complete my profile', href: '/customer.html', block: true })}</div>`,
      footer: '<p>Signed in with the wrong account? <button type="button" class="auth__link-btn" data-acct-signout>Sign out</button></p>',
    });
  }
  function loadFailed(message) {
    document.title = pageTitle('My account');
    root.innerHTML = authLayout({
      title: 'My account', titleId: 'acct-error-title',
      body: `<div class="auth-message">${authMessage('error', message)}</div><div class="auth__actions">${button({ label: 'Try again', block: true, attrs: { 'data-acct-retry': true } })}</div>`,
      footer: '<p><a href="/customer.html">Go to the ordering page</a></p>',
    });
  }
  const loading = () => `<div class="acct-loading">${skeleton({ variant: 'cards', count: 3, label: 'Loading your account…' })}</div>`;

  // ---- Data -------------------------------------------------------------------------------
  async function fetchAccount() {
    const [me, history] = await Promise.all([api('/customer/me'), api('/customer/orders')]);
    return { customer: me.customer, purchases: me.purchases, limit: me.limit, orders: history.orders };
  }
  // Returns true when the error was handled by switching screens.
  async function handleAccountError(error) {
    if (error.code === 'CUSTOMER_PROFILE_REQUIRED') { finishProfile(); return true; }
    if (error.code === 'EMPLOYEE_ACCOUNT') {
      try { await auth.signOut({ scope: 'local' }); } catch { /* Customer data was never shown. */ }
      login('This is a staff account. Use Staff sign in instead.');
      return true;
    }
    if (error.status === 401) { login('Your session expired. Sign in again to continue.'); return true; }
    if (error.status === 403) { login('This account is not linked to a customer record. Contact the farm administrator.'); return true; }
    return false;
  }
  async function load() {
    try {
      const next = await fetchAccount();
      if (disposed) return;
      account = next;
      renderAccount();
    } catch (error) {
      if (disposed) return;
      if (!(await handleAccountError(error))) loadFailed(error.message);
    }
  }
  async function refresh(trigger) {
    if (busy || !account) return;
    busy = true;
    trigger.disabled = true;
    const label = trigger.querySelector('span');
    if (label) label.textContent = 'Checking…';
    try {
      const next = await fetchAccount();
      if (disposed) return;
      account = next;
      renderSection();
      toast('Orders and purchases are up to date.', { tone: 'success' });
      root.querySelector('[data-acct-refresh]')?.focus();
    } catch (error) {
      if (disposed || await handleAccountError(error)) return;
      toast(error.message, { tone: 'danger', title: "Couldn't check for updates" });
    } finally {
      busy = false;
      const current = root.querySelector('[data-acct-refresh]');
      if (current) { current.disabled = false; const span = current.querySelector('span'); if (span) span.textContent = 'Check for updates'; }
    }
  }
  async function signOut() {
    const { error } = await auth.signOut({ scope: 'local' });
    if (error) throw error;
    login();
    root.querySelector('#auth-title')?.focus();
  }

  // ---- Dashboard --------------------------------------------------------------------------
  // The header (with the name menu and Sign Out) and the sub-nav render once; switching
  // sections only replaces the panel.
  function renderAccount() {
    document.title = pageTitle('My account');
    const known = { state: 'customer', name: account.customer.customer_name };
    root.innerHTML = `<div class="acct-page" data-acct-page>${siteHeader({ account: known })}<main id="main-content" class="acct" tabindex="-1" data-acct-main><div class="acct__wrap">
  <div class="acct__intro"><h1>My account</h1><p class="acct__lead">Your orders, purchases and account details.</p></div>
  <div class="acct__layout">
    <nav class="acct-nav" aria-label="My account sections"><ul>${SECTIONS.map(s => `<li><a class="acct-nav__link" href="#${s.id}" data-acct-nav="${s.id}"${s.id === section ? ' aria-current="page"' : ''}>${icon(s.icon)}<span>${esc(s.label)}</span></a></li>`).join('')}</ul></nav>
    <section class="acct__panel" aria-labelledby="acct-section-title" data-acct-panel>${sectionHtml()}</section>
  </div>
</div></main>${siteFooter({ signedIn: true })}</div>`;
    mountSiteHeader(root.querySelector('[data-acct-page]'), { account: known, onSignOut: signOut });
  }
  function renderSection({ focus = false } = {}) {
    const panel = root.querySelector('[data-acct-panel]');
    if (!panel || !account) return;
    panel.innerHTML = sectionHtml();
    for (const link of root.querySelectorAll('[data-acct-nav]')) {
      if (link.dataset.acctNav === section) { link.setAttribute('aria-current', 'page'); link.scrollIntoView({ block: 'nearest', inline: 'nearest' }); }
      else link.removeAttribute('aria-current');
    }
    if (focus) panel.querySelector('#acct-section-title')?.focus();
  }
  const heading = (title, sub, action = '') => `<div class="acct__panel-head"><div><h2 id="acct-section-title" tabindex="-1">${esc(title)}</h2>${sub ? `<p class="acct__sub">${esc(sub)}</p>` : ''}</div>${action}</div>`;
  const refreshButton = () => button({ label: 'Check for updates', variant: 'secondary', size: 'sm', iconName: 'refresh', attrs: { 'data-acct-refresh': true } });
  const orderNow = () => button({ label: 'Order eggs', href: '/customer.html', iconName: 'cart' });
  const countOf = status => account.orders.filter(o => o.status === status).length;

  function sectionHtml() {
    const { customer, orders, purchases, limit } = account;
    if (section === 'orders') {
      const choices = ['all', ...ORDER_STATUSES];
      return heading('Orders', 'Your recent orders and where each one stands.', refreshButton())
        + (orders.length
          ? `<div class="acct-filter" role="group" aria-label="Show orders by status">${choices.map(choice => `<button type="button" class="acct-filter__btn" data-filter="${choice}" aria-pressed="${filter === choice}">${choice === 'all' ? 'All' : choice}<span class="acct-filter__count">${choice === 'all' ? orders.length : countOf(choice)}</span></button>`).join('')}</div><p class="ui-sr-only" role="status" data-filter-status></p><div data-order-list>${orderListHtml()}</div>`
          : emptyState({ title: 'No orders yet', body: 'Orders you place appear here with their status.', action: orderNow() }));
    }
    if (section === 'purchases') {
      const rows = purchases.map(p => {
        const type = saleTypes[p.sale_type] || { label: p.sale_type, tone: 'neutral' };
        return `<tr role="row"><td role="cell" data-label="Date">${esc(formatDate(p.sale_date))}</td><td role="cell" data-label="Sale number">${esc(p.sale_no)}</td><td role="cell" data-label="Items">${purchaseItems(p.items)}</td><td role="cell" data-label="Type">${badge(type.label, { tone: type.tone })}</td><td role="cell" class="is-numeric" data-label="Total">${esc(formatPeso(p.total_amount))}</td></tr>`;
      }).join('');
      return heading('Purchase History', 'Completed orders and farm sales recorded for your account.', refreshButton())
        + (purchases.length
          ? `<div class="ui-table-wrap" role="region" aria-label="Purchase history" tabindex="0"><table class="ui-table acct-table" role="table"><caption class="ui-sr-only">Purchase history</caption><thead role="rowgroup"><tr role="row"><th scope="col" role="columnheader">Date</th><th scope="col" role="columnheader">Sale number</th><th scope="col" role="columnheader">Items</th><th scope="col" role="columnheader">Type</th><th scope="col" role="columnheader" class="is-numeric">Total</th></tr></thead><tbody role="rowgroup">${rows}</tbody></table></div><p class="acct__note">Showing up to ${esc(limit)} recent purchases. An order is listed here once the farm marks it completed.</p>`
          : emptyState({ title: 'No purchases yet', body: 'An order appears here after the farm marks it completed.', action: orderNow() }));
    }
    if (section === 'profile') {
      return heading('Profile', 'The details the farm uses for your orders.')
        + `<dl class="acct-profile"><div><dt>Full name</dt><dd>${esc(customer.customer_name)}</dd></div><div><dt>Customer ID</dt><dd>${esc(customer.customer_id)}</dd></div><div><dt>Mobile number</dt><dd>${esc(customer.contact_no || 'Not provided')}</dd></div></dl>`
        + '<p class="acct__note">These details cannot be changed online. Ask the farm if something needs updating.</p>';
    }
    if (section === 'security') {
      return heading('Security', 'Change the password you use to sign in.')
        + `<form id="customer-password" class="auth-form acct-security" novalidate>${passwordField({ id: 'customer-new-password', name: 'password', label: 'New password', autocomplete: 'new-password', hint: 'At least 8 characters.', required: false, attrs: { required: true, minlength: 8, 'data-validate': 'new-password' } })}${passwordField({ id: 'customer-confirm-password', name: 'confirmation', label: 'Confirm new password', autocomplete: 'new-password', required: false, attrs: { required: true, minlength: 8, 'data-validate': 'match:customer-new-password' } })}<div class="auth-message" data-security-message role="status" aria-live="polite"></div><div>${button({ label: 'Update password', type: 'submit' })}</div></form>`;
    }
    // Overview: welcome, order counts and the latest order (orders arrive newest first).
    const latest = orders[0];
    return heading(`Welcome back, ${customer.customer_name}`, 'Here is where your orders stand.')
      + `<div class="ui-stat-grid acct-stats">${statCard({ label: 'Pending', value: String(countOf('Pending')), hint: 'Waiting for the farm to confirm', tone: 'warning' })}${statCard({ label: 'Confirmed', value: String(countOf('Confirmed')), hint: 'Arrange pickup or delivery', tone: 'info' })}${statCard({ label: 'Completed', value: String(countOf('Completed')), hint: 'Recorded as purchases', tone: 'success' })}</div>`
      + `<div class="acct__block"><div class="acct__block-head"><h3>Latest order</h3>${latest ? '<a href="#orders">View all orders</a>' : ''}</div>${latest
        ? `<ul class="order-cards acct-latest" role="list">${orderCard(latest, { labels: 'status' })}</ul>`
        : emptyState({ title: 'No orders yet', body: 'Your first order will appear here.', action: orderNow() })}</div>`;
  }
  function orderListHtml() {
    const shown = filter === 'all' ? account.orders : account.orders.filter(o => o.status === filter);
    if (!shown.length) return emptyState({ title: `No ${filter.toLowerCase()} orders`, body: 'Choose another status to see more orders.' });
    return `<ul class="order-cards" role="list">${shown.map(o => orderCard(o, { labels: 'status' })).join('')}</ul>`;
  }
  async function updatePassword(form) {
    if (busy) return;
    const feedback = form.querySelector('[data-security-message]');
    if (!validateForm(form)) { showAuthMessage(feedback, 'status', ''); return; }
    busy = true;
    const submitButton = form.querySelector('button[type="submit"]');
    setBusy(submitButton, true, 'Updating…');
    try {
      // The password goes only to Supabase Auth, never to the EggTrack API.
      const { error } = await auth.updateUser({ password: form.elements.password.value });
      if (error) throw error;
      showAuthMessage(feedback, 'success', 'Password updated.');
    } catch (error) {
      showAuthMessage(feedback, 'error', passwordProblem(error));
    } finally {
      form.reset();
      busy = false;
      setBusy(submitButton, false);
    }
  }

  // ---- Events (root survives every screen; listeners check what they act on) --------------
  liveValidation(root);
  root.addEventListener('click', async event => {
    const choice = event.target.closest('[data-filter]');
    if (choice && account) {
      filter = choice.dataset.filter;
      for (const btn of root.querySelectorAll('[data-filter]')) btn.setAttribute('aria-pressed', String(btn === choice));
      root.querySelector('[data-order-list]').innerHTML = orderListHtml();
      const count = filter === 'all' ? account.orders.length : countOf(filter);
      root.querySelector('[data-filter-status]').textContent = `Showing ${count} ${filter === 'all' ? '' : filter.toLowerCase() + ' '}order${count === 1 ? '' : 's'}.`;
      return;
    }
    const refreshTrigger = event.target.closest('[data-acct-refresh]');
    if (refreshTrigger) { await refresh(refreshTrigger); return; }
    if (event.target.closest('[data-acct-retry]')) { root.innerHTML = loading(); await load(); return; }
    if (event.target.closest('[data-acct-signout]')) {
      const { error } = await auth.signOut({ scope: 'local' });
      if (error) toast('Sign out did not finish. Please try again.', { tone: 'danger', title: 'Still signed in' });
      else login();
    }
  });
  root.addEventListener('submit', event => {
    if (event.target.id !== 'customer-password') return;
    event.preventDefault();
    void updatePassword(event.target);
  });
  const onHashChange = () => {
    const next = sectionFromHash();
    if (disposed || !next || !account || !root.querySelector('[data-acct-panel]')) return;
    if (next !== section) { section = next; renderSection({ focus: true }); }
  };
  window.addEventListener('hashchange', onHashChange);
  // api.js reports a missing or rejected session: show sign-in (the session is not signed out).
  const onUnauthorized = () => { if (!disposed && account) login('Your session expired. Sign in again to continue.'); };
  window.addEventListener('eggtrack:unauthorized', onUnauthorized);
  // Back/forward can restore this page from memory after signing in or out elsewhere in the tab.
  const onPageShow = async event => {
    if (!event.persisted || disposed || busy || !auth) return;
    const result = await auth.getSession().catch(() => null);
    if (!result || result.error) return;
    if (!result.data.session && account) login();
    else if (result.data.session && !account) { root.innerHTML = loading(); await load(); }
  };
  window.addEventListener('pageshow', onPageShow);

  root.innerHTML = loading();
  void (async () => {
    try {
      const { data, error } = await auth.getSession();
      if (error) throw error;
      if (data.session) await load();
      else if (!disposed) login();
    } catch {
      if (!disposed) login('Sign-in is unavailable. Try again.');
    }
  })();
  return () => {
    disposed = true;
    window.removeEventListener('hashchange', onHashChange);
    window.removeEventListener('eggtrack:unauthorized', onUnauthorized);
    window.removeEventListener('pageshow', onPageShow);
  };
}
