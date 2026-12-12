import './style.css';
import { api, supabase, signInMessage } from './api.js';
import { callbackOrigin } from './callback-config.js';
import { storefrontCallback as callback } from './registration-callback.js';
import { escapeHtml as esc, formatPeso, formatCentavos, toCentavos, formatDate } from './ui.js';

const root = document.querySelector('#customer-app');
let sessionGeneration = 0;
let products = [], orders = [], cart = {}, customer = null, busy = false, message = '';
const money = value => formatPeso(value);
const statusClass = value => String(value || '').toLowerCase();

const request = (path, options) => api('/customer' + path, options);
function clearCustomer(){
  sessionGeneration++;
  customer=null; orders=[]; products=[]; cart={}; message='';
}
function customerError(error){
  if(error.code==='EMPLOYEE_ACCOUNT')return 'This is a staff account. Use Staff sign in.';
  if(error.code==='EMAIL_UNCONFIRMED')return 'Confirm your email before completing your profile.';
  return error.message;
}

function setMessage(text, type = 'status') {
  message = text;
  const el = root.querySelector('[data-message]');
  if (el) {
    el.textContent = text;
    el.dataset.kind = type;
  }
}

function authView(mode = 'login') {
  const signup = mode === 'register' || mode === 'profile';
  const profileOnly = mode === 'profile';
  root.innerHTML = `<main class="login-page"><section class="login-card" aria-labelledby="portal-title"><div class="login-brand"><span class="brand">EggTrack</span><p>Golden Nest Poultry Farm · Customer Portal</p></div><h1 id="portal-title">${profileOnly ? 'Finish your customer profile' : signup ? 'Create your account' : 'Customer sign in'}</h1><form id="customer-auth-form" data-mode="${mode}">${profileOnly ? `<div class="field"><label for="customer-name">Full name</label><input id="customer-name" name="customer_name" maxlength="50" autocomplete="name" required></div><div class="field"><label for="customer-phone">Mobile number</label><input id="customer-phone" name="contact_no" inputmode="numeric" pattern="09[0-9]{9}" maxlength="11" placeholder="09XXXXXXXXX" autocomplete="tel" required></div>` : ''}${profileOnly ? '' : `<div class="field"><label for="customer-email">Email</label><input id="customer-email" name="email" type="email" autocomplete="email" required></div><div class="field"><label for="customer-password">Password</label><input id="customer-password" name="password" type="password" minlength="${signup ? 8 : 1}" autocomplete="${signup ? 'new-password' : 'current-password'}" required></div>`}<p class="form-feedback" data-message role="status">${esc(message)}</p><button class="button primary" type="submit" ${busy ? 'disabled' : ''}>${profileOnly ? 'Save profile' : signup ? 'Create account' : 'Sign in'}</button></form>${profileOnly ? '<button type="button" class="text-button" data-action="signout">Sign out</button>' : `<p class="login-footer">${signup ? 'Already have an account?' : 'New to EggTrack?'} <button class="text-button" data-switch="${signup ? 'login' : 'register'}">${signup ? 'Sign in' : 'Create an account'}</button></p>`}<p class="login-footer"><a href="/">Staff sign in</a></p></section></main>`;
}

function shell() {
  document.title = 'Customer Portal | EggTrack';
  root.innerHTML = `<div class="portal-shell"><header class="portal-header"><a class="brand" href="/customer.html">EggTrack<small>Golden Nest Poultry Farm</small></a><div class="portal-account"><a href="/customer-portal">My account</a><span>${esc(customer.customer_name)}</span><button class="button secondary" data-action="signout">Sign out</button></div></header><main class="portal-main"><section class="portal-welcome"><div><p class="eyebrow">CUSTOMER PORTAL</p><h1>Fresh eggs, made simple.</h1><p>Browse available egg sizes, place an order, and follow its status.</p></div></section><section class="portal-section"><div class="section-heading"><div><h2>Available eggs</h2><p>Prices are shown per egg. One tray contains 30 eggs.</p></div></div><div class="product-grid">${products.map(p => `<article class="product-card"><div class="product-visual"><span class="egg-mark">EGG</span></div><div class="product-info"><h3>${esc(p.size_name)}</h3><p class="product-price">${money(p.unit_price)} <small>/ egg</small></p><p class="helper">${Number(p.available_trays)} full trays available</p><label for="qty-${esc(p.size_id)}">Tray quantity</label><input id="qty-${esc(p.size_id)}" type="number" min="0" max="${Math.min(1000, Number(p.available_trays))}" step="1" value="${cart[p.size_id] || 0}" data-cart-size="${esc(p.size_id)}" ${Number(p.available_trays) < 1 ? 'disabled' : ''}></div></article>`).join('')}</div></section><section class="portal-order-layout"><div class="portal-section order-box"><h2>Your order</h2><div data-cart-summary>${cartSummary()}</div><form id="place-order-form"><div class="field"><label for="order-notes">Order notes (optional)</label><textarea id="order-notes" name="notes" maxlength="250" rows="3" placeholder="Pickup or delivery details, preferred schedule, etc."></textarea></div><p class="form-feedback" data-message role="status">${esc(message)}</p><button class="button primary" type="submit" ${busy ? 'disabled' : ''}>Place order</button></form><p class="helper">Your order will be sent to the farm for confirmation. Stock is checked again before completion.</p></div><div class="portal-section"><h2>My orders</h2><div class="customer-orders">${orders.length ? orders.map(order => `<article class="customer-order"><div class="order-topline"><strong>${esc(order.order_id)}</strong><span class="status-pill ${statusClass(order.status)}">${esc(order.status)}</span></div><p class="helper">${esc(formatDate(order.created_at))}</p><ul>${order.items.map(item => `<li>${esc(item.size_name)} — ${item.trays} tray(s)</li>`).join('')}</ul><strong>${money(order.total_amount)}</strong>${order.notes ? `<p class="helper">Note: ${esc(order.notes)}</p>` : ''}</article>`).join('') : '<p class="empty">You have not placed an order yet.</p>'}</div></div></section><footer class="portal-footer">EggTrack · Golden Nest Poultry Farm</footer></main></div>`;
}

function cartSummary() {
  const selected = products.filter(p => Number(cart[p.size_id]) > 0);
  if (!selected.length) return '<p class="empty">Your cart is empty. Choose a tray quantity above.</p>';
  let total = 0n;
  const rows = selected.map(p => {
    const trays = Number(cart[p.size_id]);
    const line = toCentavos(p.unit_price) * 30n * BigInt(trays);
    total += line;
    return `<div class="cart-line"><span>${esc(p.size_name)} × ${trays} tray(s)</span><strong>${formatCentavos(line)}</strong></div>`;
  }).join('');
  return `${rows}<div class="cart-total"><span>Estimated total</span><strong>${formatCentavos(total)}</strong></div>`;
}

async function loadPortal() {
  const generation=sessionGeneration;
  const [catalog, history, profile] = await Promise.all([
    request('/catalog'),
    request('/orders'),
    request('/me'),
  ]);
  if(generation!==sessionGeneration)return;
  products = catalog.products;
  orders = history.orders;
  customer = profile.customer;
  shell();
}

root.addEventListener('submit', async event => {
  const form = event.target;
  if (!['customer-auth-form', 'place-order-form'].includes(form.id)) return;
  event.preventDefault();
  if (busy || !supabase) return;
  busy = true;
  const button = form.querySelector('[type="submit"]');
  if (button) {
    button.disabled = true;
    button.textContent = 'Please wait…';
  }
  try {
    if (form.id === 'customer-auth-form') {
      const data = Object.fromEntries(new FormData(form));
      if (form.dataset.mode === 'profile') {
        await request('/register', {
          method: 'POST',
          body: JSON.stringify({ customer_name: data.customer_name, contact_no: data.contact_no }),
        });
      } else if (form.dataset.mode === 'register') {
        const { data: created, error } = await supabase.auth.signUp({
          email: data.email.trim(),
          password: data.password,
          options:{emailRedirectTo:callbackOrigin(location.origin,import.meta.env.VITE_APP_ORIGIN,import.meta.env.MODE==='staging')+'/customer.html'},
        });
        if (error) throw new Error('Signup could not be completed. Please try again.');
        if (!created.session) {
          message = 'Check your email for confirmation instructions, then sign in to finish your profile.';
          busy = false;
          authView('login');
          return;
        }
        message = 'Finish your customer profile to place an order.';
        authView('profile');
        return;
      } else {
        const { error } = await supabase.auth.signInWithPassword({
          email: data.email.trim(),
          password: data.password,
        });
        if (error) throw new Error(signInMessage(error));
        try {
          await request('/me');
        } catch (err) {
          if (err.code === 'CUSTOMER_PROFILE_REQUIRED') {
            message = 'Please finish creating your customer profile.';
            busy = false;
            authView('profile');
            return;
          }
          throw err;
        }
      }
      await loadPortal();
    } else {
      const items = products
        .filter(p => Number(cart[p.size_id]) > 0)
        .map(p => ({ size_id: p.size_id, trays: Number(cart[p.size_id]) }));
      if (!items.length) throw new Error('Choose at least one tray before placing your order.');
      await request('/orders', {
        method: 'POST',
        body: JSON.stringify({ items, notes: new FormData(form).get('notes') || null }),
      });
      cart = {};
      await loadPortal();
      setMessage('Your order was placed successfully. The farm will review it shortly.', 'success');
    }
  } catch (error) {
    message = customerError(error) || 'Something went wrong.';
    if (form.id === 'customer-auth-form') {
      const data = supabase ? (await supabase.auth.getSession()).data : {};
      authView(data.session && ['register', 'profile'].includes(form.dataset.mode) ? 'profile' : form.dataset.mode);
    } else {
      if(customer && error.status!==401){shell();setMessage(message,'error');}
      else authView('login');
    }
  } finally {
    busy = false;
    const activeButton=root.querySelector('[type="submit"]');
    if(activeButton)activeButton.disabled=false;
  }
});

root.addEventListener('input', event => {
  const size = event.target.dataset.cartSize;
  if (!size) return;
  const product = products.find(p => p.size_id === size);
  const n = Number(event.target.value);
  if (!Number.isInteger(n) || n < 0 || n > Math.min(1000, Number(product.available_trays))) {
    event.target.setCustomValidity(`Enter 0 to ${product.available_trays} trays.`);
    event.target.reportValidity();
    event.target.value = cart[size] || 0;
    return;
  }
  event.target.setCustomValidity('');
  cart[size] = n;
  const summary = root.querySelector('[data-cart-summary]');
  if (summary) summary.innerHTML = cartSummary();
});

root.addEventListener('click', async event => {
  const switcher = event.target.closest('[data-switch]');
  if (switcher) {
    message = '';
    authView(switcher.dataset.switch);
    return;
  }
  const signout = event.target.closest('[data-action="signout"]');
  if (signout) {
    const {error}=await supabase.auth.signOut({scope:'local'});
    if(error){setMessage('Sign out failed. Please try again.','error');return;}
    clearCustomer();
    authView('login');
  }
});

(async () => {
  if (!supabase) {
    message = 'Authentication is not configured. Contact the farm administrator.';
    authView('login');
    return;
  }
  supabase.auth.onAuthStateChange(event=>{if(event==='SIGNED_OUT'){clearCustomer();authView('login');}});
  window.addEventListener('eggtrack:unauthorized',()=>{clearCustomer();message='Your session expired. Sign in again.';authView('login');});
  try {
    if(callback){
      if(callback.error)throw new Error('This confirmation link is invalid or expired.');
      const result=callback.tokens?await supabase.auth.setSession(callback.tokens):callback.code?await supabase.auth.exchangeCodeForSession(callback.code):null;
      if(result?.error)throw new Error('Confirmation failed. Sign in again or request a new link.');
    }
    const { data } = await supabase.auth.getSession();
    if (data.session) {
      try {
        await request('/me');
        await loadPortal();
      } catch (error) {
        if (error.code === 'CUSTOMER_PROFILE_REQUIRED') authView('profile');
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