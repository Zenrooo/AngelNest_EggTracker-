# EggTrack backend

Run the current authenticated Express API with `npm.cmd start --prefix backend`. See the [current setup and API testing instructions](../README.md). Reads use explicit read-only transactions. Authorized writes use separate read-write transactions. Run `npm.cmd run verify:pool --prefix backend` to verify both modes on the configured pool without changing farm records.

## Archived November connection checkpoint

The following setup notes, public endpoint examples and test results describe the November checkpoint. The final API requires an active linked employee for egg sizes and all other farm resources.

The backend now loads the repository-root `.env` through `src/env.js`, preserving the original loading location regardless of the terminal working directory. `.env` is ignored and not tracked by Git. It was not edited by this implementation.

## Setup and run (Windows PowerShell)

From the existing repository:

```powershell
Set-Location 'C:\Users\Zenro\CSSC21\AngelNest_EggTracker-'
npm.cmd ci --prefix backend
npm.cmd start --prefix backend
```

For development with restart-on-change, use `npm.cmd run dev --prefix backend` instead. Restart manually after saving root `.env` changes. The server listens only on 127.0.0.1; default port 3000, or the PORT value in your environment.

In root `.env`, save `DATABASE_URL=` followed by the actual Supabase **Session pooler URI, port 5432**. Use the database password, not a publishable API key or service-role key. URL-encode special characters in the password. Do not paste credentials into chat, logs, Git or screenshots. The `.env.example` contains placeholders only; do not replace your existing .env wholesale.

An optional `DATABASE_CA_CERT` points to the CA certificate downloaded from the project's database connection settings if certificate trust requires it. Relative paths are resolved from the repository root. TLS peer and hostname verification stay enabled; do not set NODE_TLS_REJECT_UNAUTHORIZED=0. URI sslmode=require/verify-ca/verify-full is accepted, but this module always enforces full TLS verification. Other URI options are rejected to prevent overriding TLS/read-only settings. The pg documentation explains why connection-string SSL parameters can override SSL objects: https://node-postgres.com/features/ssl

If npm reports a certificate-chain error on this PC, use Windows system trust while preserving verification:

```powershell
node --use-system-ca 'C:\Program Files\nodejs\node_modules\npm\bin\npm-cli.js' ci --prefix backend
```

## Endpoints

In a second PowerShell terminal:

```powershell
Invoke-RestMethod 'http://127.0.0.1:3000/api/health' | ConvertTo-Json
Invoke-RestMethod 'http://127.0.0.1:3000/api/egg-sizes' | ConvertTo-Json -Depth 5
```

`GET /api/health` preserves `{ "status": "ok", "application": "EggTrack" }`. It is liveness only: a healthy Express process is not proof of a working database.

`GET /api/egg-sizes` performs exactly:

```sql
SELECT size_id, size_name, unit_price FROM public.egg_size ORDER BY size_id;
```

Success is HTTP 200 `{ "eggSizes": [...] }`, using actual database rows. PostgreSQL NUMERIC prices remain decimal strings to preserve precision. The approved initial schema's unit_price is per egg, not per tray, and `Extra Large` is returned as stored. An empty result stays empty; there is no hard-coded fallback.

Failure is HTTP 503 with an `error.code` and safe message: DATABASE_NOT_CONFIGURED, SCHEMA_NOT_READY, SCHEMA_MISMATCH, DATABASE_ACCESS_DENIED, DATABASE_AUTH_FAILED, DATABASE_TLS_ERROR or DATABASE_UNAVAILABLE. Raw driver errors, connection strings and passwords are never sent to clients or logged by this endpoint. A permission failure must be fixed through reviewed authorization, not by disabling RLS.

## Verify safely

```powershell
npm.cmd test --prefix backend
npm.cmd run verify:database --prefix backend
```

Default tests are isolated; they never load `.env` or contact Supabase. The explicit verification command loads `.env`, runs read-only catalog checks for the ten expected tables and RLS flags, starts an ephemeral loopback API instance and tests the actual egg-size SELECT. It closes the server/pool afterward. Missing configuration exits 2 without a query; query/schema failure exits 1. Object presence is not proof of which script created the schema. This command never installs the schema or changes policies.

## Implementation and limits

- `src/database.js`: reusable pg Pool, maximum 3 connections per backend process; connection/idle timeouts 10 seconds, statement timeout 10 seconds, client query timeout 12 seconds. Sessions default to read-only for this verification stage. Pool shutdown and idle errors are handled.
- `src/app.js`: existing health plus egg-size handler, injectable database for tests.
- `src/server.js`: environment loading, local-only listener, startup handling and graceful shutdown.
- `scripts/verify-database.js`: opt-in read-only real verification.
- `test/database.test.js`: six tests for TLS/options, pool lifecycle, SQL-backed responses, empty rows and sanitized failures.

This is a local connection checkpoint, not a public authenticated API. Direct PostgreSQL uses the role in DATABASE_URL; it does not automatically impersonate a Supabase Auth user. A database owner or BYPASSRLS role can already have privileges that ordinary users do not. This code never changes roles, disables RLS, creates permissive policies or changes grants. Successful owner access must not be presented as proof of end-user authorization. Before serving sensitive data or deployment, agree on least-privilege roles and Auth integration. No write routes or inventory/production/packing/sales changes are included.

## Results on 22 November 2026

- Installed pg 8.23.1 and backend dependencies; package-lock updated.
- Backend tests: 6 passed. Existing frontend tests: 10 passed.
- JavaScript syntax checks passed.
- Actual backend startup verified on temporary port 43184: health 200; egg-sizes 503 DATABASE_NOT_CONFIGURED.
- `verify:database` reported missing DATABASE_URL, so no live query was attempted and execution of the initial schema could not be confirmed.
- No real Supabase query success is claimed. Save DATABASE_URL privately and rerun verification.
- Original and reviewed SQL files unchanged; no GitHub connection, commit, push, merge, live SQL mutation, RLS or schema changes.

## Customer portal API additions

The customer API is mounted separately from employee authentication at `/api/customer`. It verifies the Supabase bearer token and maps the auth user to `customer_auth_link`; it does not grant customer accounts access to employee endpoints. `POST /api/customer/register` creates the customer record/link for an authenticated non-employee account. `GET /api/customer/catalog`, `GET /api/customer/orders` and `POST /api/customer/orders` provide catalog, personal order history and tray-based ordering.

The employee-only `/api/staff/orders` endpoints list requests and update statuses. Only Farm Manager and Sales Staff can manage orders. Completing a confirmed order creates an Online sale and updates inventory transactionally. Apply `supabase/migrations/202612110001_customer_portal_orders.sql` before calling these endpoints.
