// index.html serves three pages from one build entry:
//   /                 -> public egg catalog (homepage, no login)
//   /customer-portal  -> customer My Account (account.js, new design only)
//   /index.html       -> staff application (and its SPA routes: /register, /invite/accept, ...)
// Supabase may send auth results (#access_token, #error, ...) to the Site URL "/", and old staff
// bookmarks use "/#dashboard" — both still go to the staff app so callbacks keep working.
import { pageTitle } from './config/brand.js';
const staffPages = ['dashboard', 'production', 'inventory', 'sales', 'expenses', 'customers', 'employees', 'orders', 'nosql'];
const hash = location.hash.slice(1);
const authResult = /(?:^|&)(?:access_token|refresh_token|token_hash|error|error_code|code)=/.test(hash);
const staffBookmark = staffPages.includes(hash);

if (location.pathname === '/' && staffBookmark) history.replaceState(null, '', '/index.html' + location.hash);
if (location.pathname === '/' && !authResult && !staffBookmark) {
  document.title = pageTitle('Egg prices and availability');
  import('./store.js');
} else if (location.pathname === '/customer-portal' && !authResult) {
  import('./account.js');
} else {
  import('./main.js');
}
