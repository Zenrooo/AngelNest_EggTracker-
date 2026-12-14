# EggTrack — Golden Nest Poultry Farm

EggTrack manages egg production, inventory, walk-in sales, online customer orders, expenses and employees for Golden Nest Poultry Farm.

- **Frontend:** Vite + vanilla JavaScript (`frontend/`). Pages: `index.html` serves the public egg catalog at `/` (homepage) and the staff app at `/index.html` (one entry, `src/entry.js`, picks the page); customer storefront `customer.html`, password recovery `recovery.html`. `/store.html` still shows the catalog.
- **Backend:** Node.js + Express REST API (`backend/`). Verifies every Supabase session and checks the employee role or customer link in PostgreSQL.
- **Auth:** Supabase Authentication (email + password, email confirmation, password recovery).
- **Database:** Supabase PostgreSQL. MongoDB (`eggtrack_db`) is an optional, separate coursework dataset used only by the NoSQL Database page.

## 1. Get the code

```powershell
git clone https://github.com/Zenrooo/AngelNest_EggTracker-.git
Set-Location AngelNest_EggTracker-
git checkout feature/eggtrack-auth-and-customer-portal
npm.cmd ci --prefix backend
npm.cmd ci --prefix frontend
```

Requires Node.js 24 or later.

## 2. Configure (private files, never committed)

```powershell
Copy-Item .env.example .env
Copy-Item frontend/.env.example frontend/.env.local
```

| File | Variables | Notes |
|---|---|---|
| `.env` (repository root) | `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `DATABASE_URL`, optional `DATABASE_CA_CERT` | Backend only. `DATABASE_URL` is the Supabase **Session pooler** URI on port 5432 (Dashboard → Connect). |
| `.env` | `EGGTRACK_REGISTRATION_ENABLED`, `SUPABASE_SECRET_KEY` | Only for employee self-registration (section 5). The secret key stays on the server. |
| `frontend/.env.local` | `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` | Public values only. |

The older `NEXT_PUBLIC_SUPABASE_URL` / `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` names also work in both files. Share real values with teammates privately (not on GitHub or in group chats that get archived).

## 3. Run

Terminal 1 — API:

```powershell
npm.cmd start --prefix backend
```

Terminal 2 — website:

```powershell
npm.cmd run dev --prefix frontend
```

| Page | URL |
|---|---|
| Public egg catalog (homepage) | http://127.0.0.1:5173/ |
| Staff sign in / dashboard | http://127.0.0.1:5173/index.html |
| Customer storefront | http://127.0.0.1:5173/customer.html |
| Customer account | http://127.0.0.1:5173/customer-portal |
| Password recovery | http://127.0.0.1:5173/recovery.html |
| Employee registration | http://127.0.0.1:5173/register (when enabled) |
| API health | http://127.0.0.1:3000/api/health |

Always use the same address (`127.0.0.1` **or** `localhost`) — sessions and email links are tied to the exact origin.

**Why a teammate cannot open your `127.0.0.1` link:** `127.0.0.1`/`localhost` always means "this computer". Each teammate either runs EggTrack on their own PC with the same private `.env` values (it connects to the same Supabase project and data), or you deploy one shared HTTPS site (section 7).

## 4. Accounts and roles

A Supabase Dashboard login (for managing the project) is **not** an EggTrack account. EggTrack accounts are Supabase Auth users that are **linked** to farm records:

- **Staff:** an Auth user linked (in `employee_auth_link`) to one *active* employee record. The record's position decides permissions: Farm Manager, Farm Worker, Inventory Staff, Sales Staff, Accountant. Nobody chooses their own role.
- **Customers:** an Auth user linked (in `customer_auth_link`) to one customer record created from their own verified signup. A customer account can never become staff, and staff accounts cannot use the storefront.

Links are never made by matching names, emails or phone numbers, and the API never trusts a customer or employee ID sent by the browser. This prevents someone from claiming another person's records or permissions.

| Area | Farm Manager | Sales Staff | Accountant | Farm Worker | Inventory Staff |
|---|---|---|---|---|---|
| Record production | ✓ | | | ✓ | |
| View production / inventory | ✓ | ✓ | ✓ | ✓ | ✓ |
| Record sales, manage customer orders | ✓ | ✓ | | | |
| View sales / revenue | ✓ | ✓ | ✓ | | |
| Expenses | ✓ (and delete) | | ✓ | | |
| Customers | ✓ | ✓ | list only | | |
| Employees, registration approval, NoSQL page | ✓ | | | | |

**Linking a staff account manually (database owner only, when registration is off):** in Supabase → Authentication → Users copy the person's User UID, make sure their employee record exists in EggTrack, then run in the SQL Editor:

```sql
INSERT INTO public.employee_auth_link (auth_user_id, employee_id) VALUES ('<user-uid>', 'EMP-0002');
```

## 5. Employee self-registration (optional, off by default)

Flow: employee opens **Create Account** on the staff sign-in page → verifies email → requests access → Farm Manager opens **Employees → Registration review**, selects the matching employee record and approves → the employee signs in with that record's permissions.

To turn it on:

1. Supabase → SQL Editor → run `supabase/migrations/202612130001_employee_registration.sql` once (additive; creates `employee_registration` and `registration_rate_limit`).
2. Supabase → Settings → API Keys → copy the **secret** key into the root `.env` as `SUPABASE_SECRET_KEY` (server only).
3. Set `EGGTRACK_REGISTRATION_ENABLED=true` in `.env` and restart the backend. The startup log shows `Employee registration: enabled`.

Only active non-manager records without an existing login can be approved; Farm Manager accounts must be linked manually.

## 6. Supabase Dashboard settings (Authentication)

1. **URL Configuration** → Site URL: `http://127.0.0.1:5173` (or your hosted HTTPS URL). Redirect URLs: add `http://127.0.0.1:5173/**` and `http://localhost:5173/**` (plus `https://<your-site>/**` when hosted). If a redirect URL is missing, Supabase sends users to the Site URL instead.
2. **Sign In / Providers → Email:** keep *Confirm email* on.
3. **Email delivery:** Supabase's built-in email service only delivers to members of your Supabase organization's team and allows only a few emails per hour. For demos either invite teammates' test emails to the Supabase team, or configure custom SMTP under **Authentication → Emails → SMTP Settings**. The app works with either.
4. **Email Templates:** the default *Confirm signup* and *Reset Password* templates work as-is. Optionally, to stop email link scanners from using up reset links, change the Reset Password link to `<a href="{{ .SiteURL }}/recovery.html#token_hash={{ .TokenHash }}">Reset your EggTrack password</a>` (set Site URL without a trailing slash).

Password recovery: the "Forgot password?" links on the staff and customer sign-in pages open `/recovery.html`; the email link brings the user back there to set a new password, then to the matching sign-in page. Recovery never grants farm access by itself — staff still need an active employee link.

## 7. Hosting one shared HTTPS site (manual)

The backend can serve the built frontend, so one Node web service is enough (for example Render, Railway or Fly.io):

1. Create a web service from this repository/branch with Node 24.
2. Build command: `npm ci --prefix backend && npm ci --prefix frontend && npm run build --prefix frontend`
3. Start command: `npm start --prefix backend`
4. Environment variables (in the host's secret settings, not in Git): `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `DATABASE_URL` (and `DATABASE_CA_CERT` if needed), `VITE_SUPABASE_URL`, `VITE_SUPABASE_PUBLISHABLE_KEY` (used at build time), `HOST=0.0.0.0`, `SERVE_FRONTEND=true`, `TRUST_PROXY=1`, `MONGODB_ENABLED=false`, and the registration variables if used. The host provides `PORT`.
5. In Supabase URL Configuration, set the Site URL to the new `https://…` address and add `https://…/**` to Redirect URLs.
6. Open `https://…/api/health`, then the site. Do not set `EGGTRACK_ENVIRONMENT=staging` — that mode is reserved for a separate staging Supabase project and intentionally refuses to start until that setup is reviewed.

## 8. Database files

- `supabase/initial_schema_reviewed.sql` — empty-database installation only. **Do not run `supabase/Supabase.sql` or the initial schema on the live database** (they contain `DROP TABLE`).
- `supabase/migrations/202612110001_customer_portal_orders.sql` — customer links and online orders (already installed on the EggTrack project).
- `supabase/migrations/202612130001_employee_registration.sql` — employee self-registration (section 5).
- `supabase/proposals/` — reviewed design drafts kept for reference.

## 9. Tests and API demonstration (optional)

```powershell
npm.cmd test --prefix backend
npm.cmd test --prefix frontend
npm.cmd run build --prefix frontend
```

Postman collections and guides are in `docs/` ([sign-in guide](docs/EggTrack_Postman_SignIn.md), [API design](docs/EggTrack_Final_API_Design.md)). Private Postman environments are git-ignored.

## 10. NoSQL coursework page

The optional **NoSQL Database** page connects to the separate ITCC 33 coursework dataset. Keep MongoDB Community Server running and add `MONGODB_ENABLED=true`, `MONGODB_URI=mongodb://127.0.0.1:27017` and `MONGODB_DB_NAME=eggtrack_db` to `.env`, then restart the backend. Only a Farm Manager can open it. The original sample documents are read-only in the interface, and MongoDB is never used for farm totals — if it is unavailable, the rest of EggTrack keeps working. See [Phase 4A MongoDB integration](docs/EggTrack_Phase4A_MongoDB_Integration.md).
