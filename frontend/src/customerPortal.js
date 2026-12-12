import './style.css';
import { supabase, api, signInMessage } from './api.js';
import { escapeHtml as esc, formatPeso, setBusy, showStatus } from './ui.js';
import { saleLines } from './customers.js';

// Customer side of EggTrack: sign in, then view your own record and purchases (read-only).
const root = document.querySelector('#customer-app');
const NO_ACCESS = "This account isn't linked to a customer record. Ask the farm staff to set up your login.";

function renderLogin(message = '') {
  document.title = 'Customer sign in | EggTrack';
  root.innerHTML = `<main class="login-page"><section class="login-card" aria-labelledby="login-title">
    <div class="login-brand"><span class="brand">EggTrack</span><p>Golden Nest Poultry Farm</p></div>
    <div class="login-heading"><h1 id="login-title">Customer sign in</h1><p>View your details and purchase history.</p></div>
    <form id="login-form" novalidate>
      <label for="login-email">Email</label>
      <input id="login-email" name="email" type="email" autocomplete="username" required>
      <label for="login-password">Password</label>
      <input id="login-password" name="password" type="password" autocomplete="current-password" required>
      <p class="login-feedback" id="login-feedback" role="alert">${esc(message)}</p>
      <button class="button primary login-submit" type="submit">Sign In</button>
    </form>
    <p class="login-footer">Your login is created by the farm staff. <a href="/">Staff sign in</a></p>
  </section></main>`;
  const form = root.querySelector('form'), feedback = root.querySelector('#login-feedback'), button = form.querySelector('button');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const email = form.elements.email.value.trim(), password = form.elements.password.value;
    if (!email || !password) { feedback.textContent = 'Enter your email and password.'; return; }
    if (!supabase) { feedback.textContent = 'Sign-in is unavailable. Contact the farm.'; return; }
    setBusy(button, true, 'Signing in…'); feedback.textContent = '';
    try {
      const { error } = await supabase.auth.signInWithPassword({ email, password });
      if (error) { form.elements.password.value = ''; throw new Error(signInMessage(error)); }
      await loadPortal();
    } catch (error) {
      feedback.textContent = error.message;
      setBusy(button, false);
    }
  });
}

async function loadPortal() {
  let me, sales;
  try { [me, sales] = await Promise.all([api('/customer/me'), api('/customer/sales')]); }
  catch (error) {
    if (error.status === 403) { await supabase.auth.signOut({ scope: 'local' }); throw new Error(NO_ACCESS); }
    throw error;
  }
  renderPortal(me.customer, sales.sales);
}

function renderPortal(customer, sales) {
  document.title = 'My account | EggTrack';
  const rows = sales.map(sale => `<tr><td>${esc(sale.sale_no)}</td><td>${esc(sale.sale_date)}</td><td>${esc(sale.sale_type)}</td><td>${esc(saleLines(sale.lines))}</td><td>${esc(formatPeso(sale.total_amount))}</td></tr>`).join('');
  root.innerHTML = `<main class="customer-portal">
    <div class="topbar"><div><span class="brand">EggTrack<small>Golden Nest Poultry Farm</small></span></div>
      <button class="button secondary" type="button" data-action="sign-out">Sign out</button></div>
    <section class="panel"><h2>My details</h2><dl class="customer-details">
      <dt>Customer ID</dt><dd>${esc(customer.customer_id)}</dd><dt>Name</dt><dd>${esc(customer.customer_name)}</dd>
      <dt>Mobile number</dt><dd>${esc(customer.contact_no || 'Not provided')}</dd></dl></section>
    <section class="panel"><h2>My purchases</h2>${sales.length
      ? `<div class="table-wrap" role="region" aria-label="My purchases" tabindex="0"><table><thead><tr><th scope="col">Sale ID</th><th scope="col">Date</th><th scope="col">Type</th><th scope="col">Eggs sold</th><th scope="col">Total</th></tr></thead><tbody>${rows}</tbody></table></div><p class="history-count">${sales.length} ${sales.length === 1 ? 'purchase' : 'purchases'}</p>`
      : '<p class="empty">No purchases are recorded under your name yet.</p>'}</section>
    <section class="panel"><h2>Change password</h2><form id="password-form" novalidate>
      <div class="field"><label for="new-password">New password (at least 10 characters)</label><input id="new-password" name="password" type="password" autocomplete="new-password" minlength="10" maxlength="72" required></div>
      <p class="form-feedback" role="status" tabindex="-1"></p><button class="button primary" type="submit">Save password</button></form></section></main>`;
  root.querySelector('[data-action="sign-out"]').addEventListener('click', async () => { await supabase.auth.signOut(); renderLogin(); });
  const form = root.querySelector('#password-form'), region = form.querySelector('.form-feedback'), button = form.querySelector('button');
  form.addEventListener('submit', async event => {
    event.preventDefault();
    const password = form.elements.password.value;
    if (password.length < 10 || password.length > 72) { showStatus(region, 'error', 'Use 10 to 72 characters.'); return; }
    setBusy(button, true); showStatus(region, 'status', '');
    const { error } = await supabase.auth.updateUser({ password });
    setBusy(button, false);
    if (error) { showStatus(region, 'error', 'The password could not be changed. Sign in again and retry.'); return; }
    form.reset(); showStatus(region, 'success', 'Password changed.');
  });
}

window.addEventListener('eggtrack:unauthorized', () => renderLogin('Your session expired. Please sign in again.'));
(async () => {
  if (!supabase) return renderLogin('Sign-in is unavailable. Contact the farm.');
  try {
    const { data } = await supabase.auth.getSession();
    if (!data.session) return renderLogin();
    await loadPortal();
  } catch (error) { renderLogin(error.message || 'Something went wrong. Please sign in again.'); }
})();
