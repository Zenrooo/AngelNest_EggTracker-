# Customer storefront and order integration

The storefront from `origin/customer-portal-fix` (`bc2084e`) now uses EggTrack’s existing Express application, Supabase sessions and PostgreSQL inventory. The integration is in the working tree of `feature/eggtrack-auth-and-customer-portal`. A disposable database and a real browser completed a customer purchase through the built application. Hosted email confirmation and production fulfillment still await live verification.

## Using the two pages

From the repository root, start Express with `npm.cmd start --prefix backend` and Vite in a second terminal with `npm.cmd run dev --prefix frontend`. Use the URL Vite prints. Staff sign in at `/`. **Customer sign in** opens `/customer.html`. A signed-in customer can select **My account** to view their profile, purchase history and password form at `/customer-portal`, then return to the shop. Customer pages use the shared API client and its configured API origin. Hosting must serve both HTML files and their built assets, and route the extensionless account page to `index.html`.

A new customer signs up through Supabase, confirms the email and completes a profile with a name and Philippine mobile number. Express obtains the identity from Supabase and checks its confirmed email before creating a new customer and link in one transaction. It never matches legacy customers by name, phone or a submitted customer ID. An existing linked customer keeps their profile and purchases. Employee-linked identities cannot register as customers. Employee invitation acceptance and employee registration approval also check for customer links under the existing identity lock. The account password form calls Supabase Auth directly.

The storefront shows server-supplied prices, available eggs expressed as full trays, a cart estimate and optional pickup or delivery notes. One tray contains 30 eggs of one size. Placing an order saves the price quoted by PostgreSQL and a pending request. Stock remains available until completion, so a confirmed order can still encounter a stock shortage.

## API and stock behavior

| Method and path | Access and result |
| --- | --- |
| GET /api/customer/catalog | Verified non-staff session. Returns egg sizes, unit prices, available eggs and full-tray counts. |
| GET /api/customer/me | Linked customer. Returns the existing customer, purchases and limit fields, with up to 100 of that customer's sales. |
| POST /api/customer/register | Verified non-staff identity with confirmed email. Accepts customer_name and contact_no. Creates a new profile and link, or returns the existing profile. |
| GET /api/customer/orders | Linked customer. Returns the most recent 100 orders for their account, with notes, status and lines. |
| POST /api/customer/orders | Linked customer. Accepts items with size_id and whole trays, plus optional notes. Validates stock and calculates prices server-side. |
| GET /api/staff/orders | Active Farm Manager or Sales Staff. Returns the 300 most recent orders with details and actions. |
| GET /api/staff/orders/:orderId | Same roles. Returns one order with customer contact, notes, totals and lines. |
| PATCH /api/staff/orders/:orderId/status | Same roles. Accepts Confirmed or Rejected for a pending order, or Completed for a confirmed order. |

Completion rechecks the employee role and account link in the write transaction, takes the same stock lock as other farm transactions, locks the order and checks each size with the existing stock updater. The sale, sale lines, stock snapshots, order status and history commit together. Repeated completion or insufficient stock returns HTTP 409. A failed line rolls back all prior lines. The existing `/api/orders` endpoints continue to represent completed online sales. Staff navigation applies the same two-role rule and refreshes affected totals and stock after completion.

The backend uses the existing verified TLS pool. Customer and staff requests use verified bearer sessions, parameterized SQL, bounded input and sanitized errors. The migration enables RLS and revokes browser-role access on the link and order tables and the new history sequence. The client receives only the public Supabase configuration. Order submission is a create operation. If the network interrupts a submission, check My orders before trying again.

## Manual migration and Supabase configuration

1. Open SQL Editor in the intended **separate staging project**. Run [the read-only preflight](../supabase/proposals/customer_orders_preflight.sql). Compare the result with [the base schema](../supabase/initial_schema_reviewed.sql). Verify `auth.users`, the one-to-one employee Auth link, the customer and employee primary keys (CHAR(8)), sale key (CHAR(10)), egg-size key (CHAR(4)), and the inventory uniqueness constraint on date and size. Check that sale totals and line totals fit NUMERIC(9,2).
2. If `customer_auth_link` exists, verify its UUID primary key references `auth.users(id)`, its non-null unique CHAR(8) customer ID references `public.customer(customer_id)`, and its creation timestamp has a default. Review existing policies and grants. Stop for review on a mismatch, unexpected browser privileges or a partial earlier order installation. If both link tables exist, this read-only query should return zero.
   ```sql
   SELECT count(*) AS overlapping_accounts
   FROM public.employee_auth_link JOIN public.customer_auth_link USING (auth_user_id);
   ```
3. For a first installation, the three order tables should be absent. After database-owner review, run [the one-time migration](../supabase/migrations/202612110001_customer_portal_orders.sql) as one transaction on staging. It creates an absent customer link table or preserves a compatible one. The new order header, line and status history tables use foreign keys, a unique completed sale reference, a primary key per order and size, and indexes for order listing and history. On any failure, roll back and inspect the existing objects before retrying. Avoid rerunning this script against existing order tables.
4. Repeat the preflight. Verify all four tables have RLS, the expected constraints and indexes exist, and browser roles have no table grants or policies authorizing direct reads or writes. Confirm the backend connection role can perform the required operations in the isolated staging database. Preserve the existing TLS and role settings.
5. In staging Supabase Authentication, enable email confirmation for customer signup and allow the exact frontend URL ending in `/customer.html`. Use the same Supabase project for frontend and backend. For separate hosted origins, configure `VITE_API_BASE_URL`, `VITE_APP_ORIGIN` and `CORS_ALLOWED_ORIGINS`. Keep existing employee callback URLs. These settings and the staging startup guard need separate operational verification.
6. Verify one real confirmation email, customer sign-in and profile link, then a synthetic purchase through an authorized staging staff account. Production migration and real-user testing require a separate decision. No live SQL was executed during this integration.

## Verification results

| Check | Result |
| --- | --- |
| Backend and frontend unit suites | 45 and 35 passed respectively. |
| PostgreSQL customer, employee, portal, invitation and registration integration suites | 54 passed on disposable PGlite with fake Supabase identities. |
| Storefront and staff order workflow | 5 passed including the parent test. Chromium exercised signup, a simulated provider confirmation callback, profile completion, tray ordering, staff sign-in, confirmation, completion, purchase history, logout and fresh customer login. |
| Stock and authorization edge cases | Competing completions returned 200 and 409 with a single sale. A two-size order lacking stock for the second size rolled back the first deduction. Rejection, illegal transitions, account isolation, forged identity/price fields and restricted staff roles passed. |
| Existing customer account and employee browser suites | Both passed, including password change through fixture Auth, session restoration and employee administration. |
| Actual local MongoDB | Two API regression tests and one browser workflow passed. Writes used disposable databases. A separate read-only count found 10 documents in each of the six original collections, 60 total. |
| Vite | Development server returned 200 with the correct entry point for /, /customer.html and /customer-portal. Production build emitted both HTML files and their JS/CSS assets, which the browser tests loaded. |
| Git | The staged index listing had the same digest before and after integration. The unstaged tracked diff passed its whitespace check. The existing staged diff reports seven extra blank lines at EOF in invitation/session files. |

For the new regression, build the frontend and run `node --test backend/integration/storefront-orders.js` from the root. It uses the same local PGlite, Playwright and Edge fixtures as the existing browser suites. Real Supabase signup, email delivery, hosted redirects, production schema compatibility and live sales were outside this run.

## Files and next Git commands

The six teammate files are the two new backend routers, customer HTML entry and storefront script, staff orders UI, and the order migration. The following explicit list also includes the shared routing and stock changes, both account-link checks, navigation, styling, build and callback configuration, preflight SQL, browser regression and documentation. Review staging from the existing feature branch. The earlier 86-file index was preserved during integration.

```powershell
Set-Location 'C:\Users\Zenro\CSSC21\AngelNest_EggTracker-'
git branch --show-current
git status --short
git diff --stat
$integrationFiles = @(
  'README.md'
  'backend/src/customer-routes.js'
  'backend/src/order-routes.js'
  'backend/src/customer-portal.js'
  'backend/src/employee-invitations.js'
  'backend/src/employee-registrations.js'
  'backend/src/farm-routes.js'
  'backend/src/final-api.js'
  'backend/integration/storefront-orders.js'
  'frontend/customer.html'
  'frontend/src/customer.js'
  'frontend/src/orders.js'
  'frontend/src/customer-portal.js'
  'frontend/src/main.js'
  'frontend/src/registration-callback.js'
  'frontend/src/style.css'
  'frontend/vite.config.js'
  'frontend/README.md'
  'supabase/migrations/202612110001_customer_portal_orders.sql'
  'supabase/proposals/customer_orders_preflight.sql'
  'docs/EggTrack_Final_API_Design.md'
  'docs/EggTrack_Customer_Portal_Integration.md'
)
git add --dry-run -- $integrationFiles
# After reviewing the listed paths, manually include this integration in the index.
git add -- $integrationFiles
git diff --cached --stat
git diff --cached --check
git status --short
```

Review the staged diff and repeat the private staged secret scan in the release-readiness plan before deciding whether to publish. The seven previously staged whitespace findings are in `backend/integration/invitation-http.js`, `backend/src/invitation-routes.js`, `backend/src/session.js`, `backend/test/invitation-routes.test.js`, `frontend/src/invitation-callback.js`, `frontend/src/invitation-setup.js`, and `frontend/src/invitations.js`.
