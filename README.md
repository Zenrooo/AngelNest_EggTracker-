# EggTrack

EggTrack manages aggregate egg production, stock, sales and expenses for Golden Nest Poultry Farm. The Vite website signs staff in with Supabase Auth and calls the Express API. The API verifies each token, looks up the active employee and checks their role before accessing PostgreSQL.

## Local setup

Use Node.js 24.0 or later with npm. On Windows, use the commands below from the repository root. Install dependencies on a fresh checkout with:

```powershell
npm.cmd ci --prefix backend
npm.cmd ci --prefix frontend
```

Keep the existing private configuration on a configured installation. On a fresh installation, configure these settings locally.

| File | Variables | Purpose |
|---|---|---|
| Root `.env` | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY` | Supabase project and public client key used to verify sessions |
| Root `.env` | `DATABASE_URL`, optional `DATABASE_CA_CERT`, optional `PORT` | PostgreSQL Session pooler on port 5432, trusted CA path and local API port |
| `frontend/.env.local` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Same Supabase project and public client key for browser sign-in |

Both applications also accept the existing aliases `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`. Vite embeds public configuration at startup or build time. Keep passwords, database URIs and privileged keys out of browser variables. The backend verifies the database certificate. A staff account needs a Supabase Auth identity linked by `employee_auth_link` to one active employee with a recognized role.

## Start the application

In one terminal, run `npm.cmd start --prefix backend`. In another, run `npm.cmd run dev --prefix frontend`. Open **http://127.0.0.1:5173** and sign in with the existing staff email and password. Vite proxies `/api` to loopback port 3000. Reuse running servers when available.

Check `http://127.0.0.1:3000/api/health` for `mode: persistent`. The employee endpoint requires a bearer token. The separate `defense` command starts the historical practice server.

## Supported operations

- **Dashboard** shows farm-wide production, stock and role-appropriate financial totals across recorded dates.
- **Production and inventory** track quantities by egg size. Stock-changing entries use the current Manila date. Each full tray represents 30 eggs of the same size.
- **Sales** use database unit prices and deduct sold eggs in the same transaction. Online orders represent completed sales. The website records walk-in tray sales.
- **Expenses** support creation, history and description correction in the website. Employee mapping and resource permissions are enforced by Express.

Staff administration and some correction operations are available only through the API. List endpoints cap result sizes. The customer-order migration adds pending orders; packing history remains outside the current schema. [Resource definitions and role permissions](docs/EggTrack_Final_API_Design.md)

## Tests and API demonstration

```powershell
npm.cmd test --prefix backend
npm.cmd test --prefix frontend
npm.cmd run build --prefix frontend
npm.cmd run verify:pool --prefix backend
```

The first two commands run isolated tests. The production build writes to ignored `frontend/dist/`. The opt-in pool check uses the configured PostgreSQL connection to verify transaction modes and a rejected zero-row lock. It changes no farm records.

1. In Postman, use **Import → Files** to import the [sign-in helper](docs/EggTrack_Postman_SignIn.postman_collection.json), [final API collection](docs/EggTrack_Final_API.postman_collection.json) and, on first setup, the [blank environment](docs/EggTrack_Final_Local.postman_environment.json).
2. Select **EggTrack Final Local**. Before recording, enter the private local sign-in variables and send **Sign in privately with Supabase**. The helper saves the short-lived token in the active environment. [Private sign-in instructions](docs/EggTrack_Postman_SignIn.md)
3. Send **00 GET Verified Employee** and **01 GET Egg Sizes**. Expect 200 for both. Request 02 creates a persistent expense and request 04 changes its description. Use an isolated database or obtain approval for those writes before running the full sequence. [Recording guide and expected responses](docs/EggTrack-final-implementation.md#postman-import-and-recording)

## Repository

`backend/src/` contains the API and database adapters. `frontend/src/` contains the website. `supabase/` holds schema references and initial-installation SQL. An existing farm database requires no initialization to run these commands. Ignore local configuration, dependency directories, build outputs and scratch tools when preparing commits.

## Customer portal and online orders

The customer portal is available at `/customer.html` when the Vite frontend is running. Customers create a Supabase Auth account, complete a customer profile (name and Philippine mobile number), browse available egg sizes, choose quantities in full trays (30 eggs each), place orders and view their order statuses. Staff sign in through the original `/` page.

Before using the customer portal, apply `supabase/migrations/202612110001_customer_portal_orders.sql` to the existing Supabase PostgreSQL database (for example, through the Supabase SQL Editor). This adds customer-auth links, order headers, order details and status history. The migration enables RLS and revokes direct browser-role access; the Express backend handles the authenticated requests. Do not expose the database connection string or privileged Supabase keys in frontend settings.

**Order workflow:** customer orders start as `Pending`. Farm Managers and Sales Staff can confirm or reject them from the new **Customer orders** page in the staff dashboard. A confirmed order can be completed; completion creates the corresponding `Online` sale and deducts its egg quantities from inventory in the same database transaction. Current stock is checked again at completion. Pending orders do not reserve inventory, so multiple requests may compete for the same stock; staff should confirm and complete orders promptly and reject an order if stock is no longer available.

The customer portal currently supports tray-based ordering and order notes. It does not process online payments, calculate delivery fees, or book delivery/pickup schedules. Those would require additional business rules and integrations.
