# EggTrack implementation and recording status

The application now follows the existing aggregate farm schema, as explicitly selected by the user on 2 December 2026. The revised contract is [EggTrack aggregate farm API design](EggTrack_Final_API_Design.md). Real-account end-to-end verification is still pending; this is not a claim that the full final defense has passed.

## Implemented

- `npm start --prefix backend` now starts the authenticated persistent API. `npm run defense` remains a separate legacy practice tool and must not be used for the final application.
- The official installed Supabase JavaScript SDK signs in with existing accounts. No local account/password lookup or browser transaction writes run in the frontend.
- Express verifies each bearer token with Supabase `getUser`, then queries `employee_auth_link` and requires exactly one active employee in a recognized role. Client-provided employee IDs and user metadata do not confer permissions.
- All business routes require authentication. Employee listing at `/api/employees` requires Farm Manager; expense reads/writes require Farm Manager or Accountant; sales reads also allow Sales Staff. The adapted role contract is documented in the revised API design.
- Persistent expense POST, GET list, GET by ID and PATCH description use parameterized SQL against `public.expense`. The verified employee ID is assigned by the server. Each read uses an explicit read-only transaction. Each authorized write uses a separate read-write transaction. IDs are allocated without overwriting existing rows.
- Production creation/correction/deletion and sale creation/cancellation update inventory in the same transaction. PostgreSQL advisory and row locks serialize stock updates. The frontend displays persistent records, submits production, sale and expense requests, supports expense description correction, and reads complete dashboard aggregates.
- Body limits, field validation, generic errors, response security headers and a local in-memory 120-request/minute/IP limit are included. The backend binds to loopback, without permissive CORS; Vite proxies `/api` to port 3000.
- Existing verified PostgreSQL TLS settings are retained. Supabase Auth uses HTTPS. Deployment beyond loopback still requires HTTPS termination and a shared rate limiter if running multiple instances.

## Configuration compatibility

Inspection found `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` in both environment files, rather than the names in the request. The backend accepts these aliases. Vite maps only those two public values to its expected `VITE_` settings. No environment file was edited or credential printed. The necessary SDK dependencies were already installed.

## Database security and pending design

Live inspection confirmed all eleven application tables have RLS enabled. The auth-link table has an authenticated-user SELECT policy. No schema, grants or policies were changed. The server uses the configured privileged database connection; its SQL authorization is enforced in Express, not automatically by the browser user's RLS identity. Keep that connection secret. A dedicated restricted database role and its grants require a separately reviewed migration and approval before use.

The user selected the aggregate schema. `/api/eggs` now represents production batches, `/api/users` employees, `/api/orders` completed online sales and `/api/trays` computed 30-egg equivalents. No schema migration was needed or applied. Pending orders, packing history, account provisioning, audit history and historical stock corrections remain outside this retained schema. See the revised design for the exact implemented routes and limits.

## Final verification, 7–8 December 2026

| Check | Result |
|---|---|
| Automated tests | 18 backend and 15 frontend tests passed. Ten frontend cases exercise the historical prototype. The production Vite build passed. |
| Live services | The signed-out site rendered, the API and Vite proxy returned persistent health, and protected reads returned 401 without a token. The configured public key returned 200 from Supabase Auth settings. A read-only database query confirmed the active manager link. Employee sign-in still needs a private account check. |
| Live PostgreSQL | Explicit read transactions reported read-only mode and rejected a zero-row locking query with SQLSTATE 25006. An explicit write transaction permitted the same zero-row statement while a concurrent read remained read-only. Later reads retained read-only mode. Aggregate sales, inventory, production and expense checks passed. No farm records or schema were changed. |
| Isolated PostgreSQL and Newman | A disposable local PostgreSQL engine loaded the reviewed schema. The sign-in helper used a fixture Auth response. Its two requests passed, then all 13 final collection requests passed 38 assertions. Requests 00–06 returned 200, 200, 201, 200, 200, 200 and 400. The corrected expense survived closing and reopening the isolated database and Express app. |
| Farm workflows | On the isolated database, production, stock and tray calculations, sale pricing, completed online orders, cancellations, insufficient-stock rollback, dashboard totals and role denials passed. The built website submitted production, a sale and an expense through Express and retrieved the corrected expense after reload. |
| Browser layout and interactions | Edge rendered the login and five farm screens with fixture data at 1920×1080, 1366×768, 768×1024 and 390×844. Expenses contained horizontal scrolling inside its table. After the workspace layout fix, Expenses also fit at 200% CSS zoom. Loading, invalid input, duplicate submit prevention, failed-read retry, mobile navigation and inline correction passed. |

For the live account check, sign in privately through the helper and send **00 GET Verified Employee**. Confirm HTTP 200, the expected employee ID, active status and role. A live run of requests 02–05 creates one persistent expense for PHP 125.50 and edits that same row. Approval for that live write remains separate from the read-only checks.

### Files changed in this verification pass

- Backend transaction handling and tests: `backend/src/database.js`, `backend/src/final-api.js`, `backend/package.json`, `backend/test/database.test.js`, `backend/test/postman.test.js` and `backend/integration/pool-transactions.js`.
- Website count labels and responsive layout: `frontend/src/main.js` and `frontend/src/style.css`.
- Postman: the private sign-in collection and its guide, the final API collection's descriptions and test labels, and the matching request files 01–05 in the authenticated collection under `postman/collections/`. The blank final environment keeps its existing configuration.
- Documentation: root, frontend, backend and docs READMEs, the final API design verification note, and this implementation and recording guide.
- Local browser tooling, screenshots, reports and disposable PostgreSQL databases are under the Git-ignored `.tmp/` directory.

## Checks on 2 December 2026

- Live verified-TLS catalog queries succeeded; EMP-0001 has one active Farm Manager auth link.
- A separate instance of the actual final app returned 200 for health and 401 for unauthenticated business routes. The existing running backend was not stopped.
- Backend: 15 tests passed. Five new tests exercise authentication failure, employee restrictions, role denials and input rejection using isolated test fixtures; they are not live Supabase sign-in evidence.
- Frontend: 10 existing prototype/domain tests passed. These do not prove the new authentication UI. Production build passed.
- Newman: eight unauthenticated access checks passed, with no failed assertions. The full authenticated collection has not yet run.
- A real PostgreSQL rollback-only test passed production +60, sale -30, server pricing, oversell rejection, sale cancellation and production deletion with stock restored. Its Auth identity was a test fixture. All test writes were rolled back.
- Supabase Auth became reachable using system CA trust and rejected an invalid test token with `bad_jwt`. TLS remains verified. Backend startup now requires Node 24 or newer; installed Node 26 was used.
- Not yet verified: browser sign-in with the real account, committed authenticated writes, persistence across a backend restart, live alternate-role sessions, concurrent overselling, or browser layout.

## Start and verify the final application

1. Check the existing listener on port 3000. Reuse the server if its health response includes `mode: persistent`.
2. If the final API is stopped, run `npm.cmd start --prefix backend`.
3. If Vite is stopped, open a second terminal and run `npm.cmd run dev --prefix frontend`. Open Vite's displayed local address and sign in with the existing Supabase account.
4. Verify `/api/health` reports `mode: persistent`. A health response without this field means the old server is still answering.
5. Confirm the employee name and role, then open Expenses. Submit only an authorized demonstration expense: this now creates real persistent data.
6. Reload the browser and confirm the expense. Restart the final backend using the same command and confirm the same expense ID remains.

An optional repeatable verification script is `backend/scripts/verify-final-persistence.js`. It creates one labeled PHP 1.00 expense, closes its own app and pool, opens new instances, reads the same row, corrects its description and checks negative-amount rejection. It leaves the verification row in the database. It needs an existing Supabase access token, not the old practice token. With that token privately copied to the clipboard, run these commands in a private PowerShell terminal before recording:

```powershell
$env:EGGTRACK_ACCESS_TOKEN = (Get-Clipboard -Raw).Trim()
try { npm.cmd run verify:final --prefix backend }
finally { Remove-Item Env:EGGTRACK_ACCESS_TOKEN; Set-Clipboard -Value '' }
```

The script never prints the token. Do not export a populated environment or send a password/token in chat.

## Postman import and recording

Use **Import** for `EggTrack_Final_API.postman_collection.json` and `EggTrack_Postman_SignIn.postman_collection.json` in this directory. On a fresh installation also import `EggTrack_Final_Local.postman_environment.json`. Select **EggTrack Final Local**, sign in privately through the helper and send request 00. The website copy button remains available pending verification with the real account. [Postman sign-in steps](EggTrack_Postman_SignIn.md)

Before OBS recording, close the environment editor, console and any token display. Requests 02 and 04 create a persistent expense and update its description. Run the full sequence on an isolated database or with explicit approval for that expense. Send the prepared requests in this order:

1. **00 GET Verified Employee** — 200; inspect the active employee and role.
2. **01 GET Egg Sizes** — 200; show sizes and prices.
3. **02 POST Create Expense** — 201; show the generated ID. This creates an actual persistent expense.
4. **03 GET Saved Expense** — 200; show the same ID and original description.
5. **04 PATCH Correct Expense** — 200; show the corrected description.
6. **05 GET Confirm Update** — 200; show the same ID and updated value.
7. **06 POST Invalid Expense** — 400; show `INVALID_EXPENSE` and the positive-amount requirement.

Request 00 stores `employeeId`; request 02 validates the response and stores `expenseId` at collection scope. Requests 03–05 resolve that generated ID automatically. Do not rerun request 02 accidentally: each successful POST creates another real expense.

For 401, sign in again and privately refresh `accessToken`. For 403, verify the employee link, active status and role; do not disable authorization. For a JSON 404, check the saved ID and environment. For HTML 404 or health without `mode`, check which server owns port 3000. For connection errors, check the listening process and Vite proxy. For 503, inspect configuration privately without disabling TLS or RLS. For 409, check stock availability and the permitted current-day correction rules.

## Speaking script for the implemented expense demonstration

Use this script only after the authenticated sequence succeeds. It describes the implemented portion, not the unfinished workflows. Allow two to three minutes with pauses for requests.

“Good day. I will demonstrate EggTrack's authenticated expense API using Postman. Postman sends HTTP requests to our Express backend, and the backend reads and writes our Supabase PostgreSQL database.

First, I will verify my signed-in employee. The backend checks the Supabase access token and looks up the linked employee record. This response identifies the active employee and their role. Expense access is limited to the Farm Manager and Accountant.

Next, I will retrieve the egg sizes. The 200 OK response contains the database's size names and unit prices. This shows the API reading our reference data.

Now I will create an expense. The prepared JSON contains a date, category, description and amount. The backend validates these fields and assigns the employee from the verified session. The 201 Created response includes the new expense ID. Postman's script saves that ID automatically for the next requests.

I will send a separate GET request for that expense. We can see the same ID, description and amount. This reads the record from PostgreSQL. In this final API, the expense is stored in the persistent expense table.

Next, I will correct its description using PATCH. The expense keeps the same ID and amount. A second GET confirms the updated description through another database read.

Finally, I will submit a negative amount. The expected response is 400 Bad Request, with a message explaining that the amount must be positive. This demonstrates validation on the server, independent of the frontend form.

These requests demonstrate authenticated access, employee-based permissions, persistent expense creation, retrieval, correction and invalid-input rejection. This version retains our aggregate farm schema: trays are calculated from available eggs, and online orders represent completed sales. It does not track pending orders or a separate packing history. Thank you.”
