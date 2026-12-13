# EggTrack Phase 5A staging verification

**Status on 12 December 2026: blocked before live acceptance.** Local HEAD is `53b148f` on `feature/eggtrack-auth-and-customer-portal`, matching the local remote-tracking ref. The checkout and process environment contained no populated staging project references or private staging configuration. The Supabase connector reported disconnected after retry, and the CLI did not supply an inventory. Whether the team already owns a separate staging project is unknown. No staging schema, Auth users, email service, hosted URL or real session could be verified. Production was not used.

## First Dashboard action

1. Open the [Supabase Dashboard](https://supabase.com/dashboard), select **EggTrack Team**, and check the project list. If an isolated staging project exists, open it. Otherwise select **New project**, choose the team, name it **EggTrack Staging**, save a new database password privately, select your region and create the project. Leave the existing **EggTrack** project alone.
2. Open the staging project's settings and record its project reference privately. Compare it with the reference of production. In the staging **Connect** dialog obtain the project URL and **Session pooler** connection string on port 5432. In **Settings → API Keys** obtain the staging publishable key. Use the matching project's CA if the system trust store requires it.
3. In **Authentication → Sign In / Providers**, enable Email and confirm that email confirmation is required. Check **Authentication → Users** to verify this is a separate directory. Use controlled test inboxes and synthetic employees/customers.
4. In **Authentication → URL Configuration**, set **Site URL** to the final staging frontend HTTPS origin. Add exact URLs on that origin ending in `/customer.html`, `/register/confirm`, `/recovery.html`, and, if invitation activation is approved, `/invite/accept` (exercise the invitation ID query used by the app). Serve both HTML entries and the recovery entry directly. Rewrite extensionless employee and account routes to the staff index. [Supabase redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls)
5. In **Authentication → Email → SMTP Settings**, enter the approved SMTP host, port, sender, username and password privately. Verify the sender with the mail provider. Disable click tracking for Auth links. Supabase’s default sender restricts delivery to project team addresses and documents a two-email-per-hour default. Check **Authentication → Rate Limits** for this project's actual settings and the resend cooldown before testing multiple accounts. [SMTP](https://supabase.com/docs/guides/auth/auth-smtp) · [Rate limits](https://supabase.com/docs/guides/auth/rate-limits)
6. *(Optional, updated 13 December 2026.)* The recovery page now accepts the **default** Reset Password email (implicit-flow tokens, scrubbed from the address bar immediately). To additionally protect reset links from email scanners, set **Authentication → Email Templates → Reset Password** to the anchor below; the page then verifies the one-time token only after the recipient clicks Continue. Set Site URL without a trailing slash. For signup and invitation templates retain the provider verification step and configured redirect destination. [Email template variables](https://supabase.com/docs/guides/auth/auth-email-templates)

```html
<a href="{{ .SiteURL }}/recovery.html#token_hash={{ .TokenHash }}">Reset your EggTrack password</a>
```

## Isolated configuration

Create private files only if absent. These commands do not start Express, run a migration or contact a database.

```powershell
Set-Location 'C:\Users\Zenro\CSSC21\AngelNest_EggTracker-'
git status --short --branch
if (!(Test-Path backend/.env.staging)) { Copy-Item backend/.env.staging.example backend/.env.staging }
if (!(Test-Path frontend/.env.staging.local)) { Copy-Item frontend/.env.staging.example frontend/.env.staging.local }
git check-ignore -v backend/.env.staging frontend/.env.staging.local
code backend/.env.staging frontend/.env.staging.local
```

| Location | Required values |
| --- | --- |
| Backend only | `EGGTRACK_ENVIRONMENT=staging`, distinct `STAGING_SUPABASE_REF` and `PRODUCTION_SUPABASE_REF`, staging `SUPABASE_URL`, `SUPABASE_PUBLISHABLE_KEY`, `DATABASE_URL` with URL-encoded password, optionally `DATABASE_CA_CERT`. |
| Hosted Express | `STAGING_FRONTEND_ORIGIN` and `CORS_ALLOWED_ORIGINS` equal the trusted frontend HTTPS origin, `HOST=0.0.0.0`, platform `PORT`. Inject via server secrets. Keep `MONGODB_ENABLED=false` on the staging host unless a separate coursework database is approved. |
| Frontend build | `VITE_APP_ORIGIN` = frontend origin, `VITE_API_BASE_URL` = Express HTTPS origin without /api, `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` from staging. Supply both project refs as build checks. Opaque publishable keys require an actual provider check. |
| Onboarding | Initially keep `EGGTRACK_REGISTRATION_ENABLED=false` and `EGGTRACK_INVITATIONS_ENABLED=false`. Registration approval requires both registration tables and a server-only `SUPABASE_SECRET_KEY`. Normal server startup still lacks a production-ready invitation adapter injection. |

The backend intentionally rejects staging startup after validating the refs and URL, even with valid credentials. It also skips loading the root development .env in staging. Do not change the environment label to get past this. To proceed after project identification, review and test the isolated runtime wiring, proxy trust and rate limits on the chosen host. The current general limiter shares a process-local budget per observed IP. Verify forwarding and behavior across replicas. Configure the server-only invitation adapter before enabling invitations, or leave invitations disabled. The frontend can be served by a static HTTPS host and Express by a long-running Node service. No hosting provider or public domain has been provisioned.

## Ordered database procedure for the staging owner

In the staging SQL Editor, compare the project reference again. Take a staging backup before applying changes. Run the two metadata scripts in `supabase/proposals/` named `employee_auth_link_preflight.sql` and `customer_orders_preflight.sql`. Also inspect any onboarding tables already present using Table Editor, constraints, policies and grants. Verify Auth owns `auth.users`. If any existing object differs from the reviewed definition, stop and compare it. Do not rerun CREATE scripts against existing objects or execute the historical `Supabase.sql`.

| Order | Repository file under supabase/ | Check before continuing |
| --- | --- | --- |
| 1 | initial_schema_reviewed.sql, then verify_initial_schema.sql | First file only for an empty application schema. Ten farm tables, four egg sizes, reference prices, FK shapes, inventory uniqueness by date/size and RLS. |
| 2 | proposals/employee_auth_link.sql | UUID primary key references auth.users and UNIQUE employee ID references employee. |
| 3 | proposals/employee_invitations.sql | Optional journal for invitations, employee/manager references and unique open invitation indexes. Keep feature off until adapter works. |
| 4 | proposals/employee_registrations.sql | Unique Auth UUID, pending/approved/rejected constraints, manager FK and unique approved employee. |
| 5 | proposals/registration_rate_limit.sql | Unique Auth identity, shared request counter and clock window. |
| 6 | migrations/202612110001_customer_portal_orders.sql | Compatible existing customer link or new one. One customer per identity, no overlapping employee identity, order header, lines, history, unique sale link and indexes. The three order tables must be absent for first installation. |

Run each approved file once, individually. Repeat both preflights. Verify RLS and revoked browser-role grants for every new application table and order history sequence. Review effective server privileges. Test identity authorization through Express. This sequence passed locally with disposable PostgreSQL and a fixture Auth schema. Actual staging metadata, migrations and permissions remain uninspected.

## Live acceptance record

All steps below are **pending**. Record date, role, HTTP status and synthetic business ID. Keep passwords, tokens, confirmation URLs and connection strings out of recordings.

1. In staging **Authentication → Users**, create a controlled confirmed manager. Through the staging database owner create a synthetic active employee with position Farm Manager and link its ID to that exact Auth UUID in employee_auth_link. Inspect both before inserting. This is the bootstrap manager. Ordinary applicants use manager approval and cannot choose a role.
2. Sign in through the staff page. In browser Network, confirm GET /api/users/me returns 200 with the expected synthetic employee and role. Reload the same tab, then sign out and verify protected navigation clears. Repeat with an approved worker. An inactive or unlinked employee must receive 403 on farm routes. A missing session must receive 401.
3. Record production in the four sizes with known positive quantities. Capture PostgreSQL stock and dashboard baselines. For one size start with at least 60 loose eggs. Verify the Accountant can record/correct an expense and a Farm Worker cannot.
4. In a fresh browser profile, register a customer at /customer.html, receive the **actual** confirmation email, follow it and complete the profile. Verify one customer link to that Auth user. Sign out, sign in and reload. Verify prices and availability. Place a one-tray order and review its Pending state.
5. Confirm and complete as Sales Staff or Farm Manager. Pending and rejected orders must leave sales totals and inventory unchanged. Completion must create one sale, deduct 30 eggs of the selected size and appear in the customer's purchase history. A repeat completion returns 409. An order that no longer has stock must roll back all lines. A second customer must see only their own records.
6. Request a recovery email at /recovery.html. Follow the real message, confirm the displayed email, enter matching passwords and sign in with the new password. Repeat with an expired or used link. Verify approval, role, active status and customer ownership are unchanged. Test a second user type.
7. Verify the HTTPS health endpoint, CORS preflight, denied foreign origin, same-tab restoration, logout and mobile layouts on the actual staging domain. Use the preflight and test logs to record the result before marking acceptance complete.

Local reproduction (existing test tools and Edge are required):

```powershell
npm.cmd test --prefix backend
npm.cmd test --prefix frontend
npm.cmd run build --prefix frontend
node --test frontend/integration/password-recovery.js backend/integration/storefront-orders.js
node --test --test-concurrency=1 backend/integration/employee-ui.js backend/integration/registration-ui.js
# After private staging frontend settings are filled, build with the staging checks.
npm.cmd run build --prefix frontend -- --mode staging
```

The ordinary production build is a packaging check and can read development public settings. Only a verified staging-mode build belongs on the staging host. See [system results and recovery procedures](EggTrack_Final_System_Readiness.md).
