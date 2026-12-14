// /customer-portal page entry (My Account). entry.js loads this instead of the staff app, so the
// page uses only the new design styles (no style.css). The dashboard itself: customer-portal.js.
import './tokens.css';
import './components.css';
import './auth.css';
import './order-card.css';
import './account.css';
import { supabase, api } from './api.js';
import { pageTitle } from './config/brand.js';
import { mountCustomerPortal } from './customer-portal.js';

document.body.classList.add('ui-base');
// index.html carries the staff theme colour; use the customer page colour here.
document.querySelector('meta[name="theme-color"]')?.setAttribute('content', '#fff9f0');
document.title = pageTitle('My account');
const root = document.querySelector('#app');
if (supabase) mountCustomerPortal(root, { auth: supabase.auth, api });
else root.innerHTML = '<p class="acct-loading" role="alert">Sign-in is unavailable. Contact the farm administrator.</p>';
