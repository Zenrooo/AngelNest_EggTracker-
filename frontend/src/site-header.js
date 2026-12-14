// Public site header and footer (homepage, /store.html and the customer ordering page).
//
// Account state uses the existing Supabase client and its tab-scoped sessionStorage session,
// so a sign-in is recognised on every page of the same browser tab. Nothing here signs anyone
// out except the explicit "Sign Out" button; an invalid session is simply shown as signed out.
// Visitors without a stored session never load the auth bundle.
import { escapeHtml as esc } from './ui.js';
import { brand } from './config/brand.js';
import { brandLogo, button, icon, toast } from './components.js';

const onHome = () => ['/', '/store.html'].includes(location.pathname);
const onShop = () => location.pathname === '/customer.html';
const onAccount = () => location.pathname === '/customer-portal';
// Signed-in customers: Shop Eggs (ordering page), My Orders (My Account → Orders), My Account.
// Everyone else: the public sections. Entries: [label, href, isCurrentPage].
function navLinks(state) {
  if (state === 'customer') {
    const ordersTab = onAccount() && location.hash === '#orders';
    return [
      ['Shop Eggs', onShop() ? '#shop' : '/customer.html', onShop()],
      ['My Orders', onAccount() ? '#orders' : '/customer-portal#orders', ordersTab],
      ['My Account', onAccount() ? '#overview' : '/customer-portal', onAccount() && !ordersTab],
    ];
  }
  const prefix = onHome() ? '' : '/';
  return [['Shop Eggs', `${prefix}#shop`, false], ['How to Order', `${prefix}#how-to-order`, false]];
}
const navHtml = state => navLinks(state).map(([label, href, current]) => `<a href="${esc(href)}"${current ? ' aria-current="page"' : ''}>${esc(label)}</a>`).join('');
// Supabase keeps its session under "sb-<project>-auth-token" in sessionStorage (see api.js).
function hasStoredSession() {
  try { return Object.keys(sessionStorage).some(key => /^sb-.+-auth-token$/.test(key)); }
  catch { return true; } // Storage blocked: ask Supabase instead of guessing.
}

function accountHtml(state, name = '') {
  if (state === 'checking') return '<span class="ui-site-account__checking" role="status">Checking sign-in…</span>';
  if (state === 'customer') {
    return `<div class="ui-account-menu"><button class="ui-account-menu__button" type="button" aria-expanded="false" aria-controls="account-menu" data-account-menu-button>${icon('user')}<span class="ui-account-menu__name">${esc(name)}</span><span class="ui-sr-only">, account menu</span>${icon('chevronDown', { className: 'ui-icon ui-account-menu__chevron' })}</button>
      <div class="ui-account-menu__panel" id="account-menu" hidden><p class="ui-account-menu__label">Signed in as<strong>${esc(name)}</strong></p><button class="ui-account-menu__item" type="button" data-action="sign-out">Sign Out</button></div></div>`;
  }
  if (state === 'profile') return button({ label: 'Finish your profile', href: '/customer.html', variant: 'secondary', size: 'sm' }) + button({ label: 'Sign Out', variant: 'ghost', size: 'sm', attrs: { 'data-action': 'sign-out' } });
  if (state === 'staff') return button({ label: 'Staff dashboard', href: '/index.html', variant: 'secondary', size: 'sm' });
  return button({ label: 'Sign In', href: '/signin.html', size: 'sm', attrs: { 'data-sign-in': true } });
}

// account: {state, name} when the page already knows who is signed in (the ordering page).
export function siteHeader({ account = null } = {}) {
  const state = account?.state || (hasStoredSession() ? 'checking' : 'guest');
  return `<a class="ui-skip" href="#main-content">Skip to content</a>
<header class="ui-site-header"><div class="ui-site-header__inner">${brandLogo({ size: 'md', href: '/' })}
  <button class="ui-menu-toggle" type="button" aria-expanded="false" aria-controls="site-menu" data-site-menu-toggle>${icon('menu')}<span>Menu</span></button>
  <div class="ui-site-menu" id="site-menu" data-site-menu>
    <nav class="ui-site-nav" aria-label="Main" data-site-nav>${navHtml(state)}</nav>
    <div class="ui-site-account" data-site-account>${accountHtml(state, account?.name)}</div>
  </div></div></header>`;
}

// The footer "Sign In" link only shows to visitors who are not signed in.
export function siteFooter({ signedIn = hasStoredSession() } = {}) {
  const contact = [
    brand.contact.phone && `Phone: ${brand.contact.phone}`,
    brand.contact.email && `Email: ${brand.contact.email}`,
    brand.contact.address,
  ].filter(Boolean);
  const social = Object.entries(brand.social).filter(([, url]) => url);
  const links = navLinks('guest').map(([label, href]) => `<a href="${esc(href)}">${esc(label)}</a>`)
    .concat(`<a href="/signin.html" data-site-signin${signedIn ? ' hidden' : ''}>Sign In</a>`)
    .concat(social.map(([name, url]) => `<a href="${esc(url)}">${esc(name[0].toUpperCase() + name.slice(1))}</a>`));
  return `<footer class="ui-site-footer"><div class="ui-site-footer__inner">
    <div><p class="ui-site-footer__brand">${esc(brand.name)}</p><p class="ui-site-footer__tagline">${esc(brand.tagline)}</p>${contact.length ? `<ul class="ui-site-footer__contact">${contact.map(line => `<li>${esc(line)}</li>`).join('')}</ul>` : ''}</div>
    <nav aria-label="Footer">${links.join('')}</nav>
    <p class="ui-site-footer__copy">© ${new Date().getFullYear()} ${esc(brand.name)}</p></div></footer>`;
}

// Wires the mobile menu, the account menu and the same-tab sign-in check.
// account: pass {state, name} to skip the check (the page already loaded the customer).
// onSignOut: optional async function that signs out and updates the page; throws on failure.
export function mountSiteHeader(host, { account: known = null, onSignOut = null } = {}) {
  const toggle = host.querySelector('[data-site-menu-toggle]');
  const menu = host.querySelector('[data-site-menu]');
  const nav = host.querySelector('[data-site-nav]');
  const account = host.querySelector('[data-site-account]');
  // Document-level listeners remove themselves once this header leaves the page.
  const lifetime = new AbortController();
  const alive = () => { if (host.isConnected) return true; lifetime.abort(); return false; };
  const listen = (target, type, handler) => target.addEventListener(type, event => { if (alive()) handler(event); }, { signal: lifetime.signal });
  let auth = null;

  const setMenu = open => {
    menu.classList.toggle('is-open', open);
    toggle.setAttribute('aria-expanded', String(open));
    toggle.querySelector('span').textContent = open ? 'Close' : 'Menu';
  };
  const accountButton = () => account.querySelector('[data-account-menu-button]');
  const setAccountMenu = (open, { focusButton = false } = {}) => {
    const btn = accountButton();
    if (!btn) return;
    btn.setAttribute('aria-expanded', String(open));
    account.querySelector('#account-menu').hidden = !open;
    if (open) account.querySelector('.ui-account-menu__item')?.focus();
    else if (focusButton) btn.focus();
  };
  let shownState = known?.state || (account.querySelector('[data-sign-in]') ? 'guest' : 'checking');
  const render = (state, name = '') => {
    shownState = state;
    account.innerHTML = accountHtml(state, name);
    nav.innerHTML = navHtml(state);
    for (const link of host.querySelectorAll('[data-site-signin]')) link.hidden = state !== 'guest';
  };
  // My Account switches sections by #hash: keep the current-page marker in step.
  listen(window, 'hashchange', () => { nav.innerHTML = navHtml(shownState); });

  toggle.addEventListener('click', () => setMenu(toggle.getAttribute('aria-expanded') !== 'true'));
  menu.addEventListener('click', event => {
    if (event.target.closest('a')) { setMenu(false); setAccountMenu(false); }
  });
  account.addEventListener('click', async event => {
    if (event.target.closest('[data-account-menu-button]')) { setAccountMenu(accountButton().getAttribute('aria-expanded') !== 'true'); return; }
    if (event.target.closest('[data-action="sign-out"]')) await signOut();
  });
  listen(document, 'click', event => { if (!event.target.closest('.ui-account-menu')) setAccountMenu(false); });
  listen(document, 'keydown', event => {
    if (event.key !== 'Escape') return;
    if (accountButton()?.getAttribute('aria-expanded') === 'true') { setAccountMenu(false, { focusButton: true }); return; }
    if (menu.classList.contains('is-open')) { setMenu(false); toggle.focus(); }
  });
  // Close the account menu when focus leaves it (keyboard users tabbing past).
  account.addEventListener('focusout', event => {
    const menuEl = account.querySelector('.ui-account-menu');
    if (menuEl && !menuEl.contains(event.relatedTarget)) setAccountMenu(false);
  });

  async function loadAuth() {
    if (!auth) auth = await import('./api.js');
    return auth;
  }
  // Signed in, but the customer record could not be read (server busy or offline).
  const fallbackName = session => session?.user?.email || 'Your account';
  const offline = error => error?.name === 'AuthRetryableFetchError' || !error?.status;
  let checks = 0;
  async function detect() {
    const run = ++checks;
    const show = (state, name) => { if (run === checks && host.isConnected) render(state, name); };
    if (!hasStoredSession()) { show('guest'); return; }
    try {
      const { supabase, api } = await loadAuth();
      if (!supabase) { show('guest'); return; }
      // getSession() returns the stored session and refreshes an expired access token first.
      const { data, error } = await supabase.auth.getSession();
      if (error) { show(offline(error) ? 'customer' : 'guest', fallbackName(null)); return; }
      if (!data.session) { show('guest'); return; }
      const lookup = async session => {
        try { show('customer', (await api('/customer/me')).customer.customer_name); return true; }
        catch (err) {
          if (err.code === 'CUSTOMER_PROFILE_REQUIRED') show('profile');
          else if (err.code === 'EMPLOYEE_ACCOUNT') show('staff');
          else if (err.status === 401) return false;
          else show('customer', fallbackName(session)); // Server unreachable: still signed in.
          return true;
        }
      };
      if (await lookup(data.session)) return;
      // The API rejected the access token: refresh it once with the existing client and retry.
      const refreshed = await supabase.auth.refreshSession();
      if (refreshed.error || !refreshed.data.session) { show(refreshed.error && offline(refreshed.error) ? 'customer' : 'guest', fallbackName(data.session)); return; }
      if (!(await lookup(refreshed.data.session))) show('guest');
    } catch {
      show('customer', fallbackName(null));
    }
  }
  async function signOut() {
    try {
      if (onSignOut) await onSignOut();
      else {
        const { supabase } = await loadAuth();
        const { error } = supabase ? await supabase.auth.signOut({ scope: 'local' }) : { error: true };
        if (error) throw error;
      }
      if (host.isConnected) { render('guest'); account.querySelector('[data-sign-in]')?.focus(); }
      toast('You have signed out.', { tone: 'success' });
    } catch {
      toast('Sign out did not finish. Please try again.', { tone: 'danger', title: 'Still signed in' });
    }
  }
  if (known) return;
  void detect();
  // Back/forward navigation can restore this page from memory with an old header: check again.
  listen(window, 'pageshow', event => { if (event.persisted) void detect(); });
}
