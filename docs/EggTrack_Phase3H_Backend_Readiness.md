# EggTrack Phase 3H — backend readiness

Local preparation only. No database metadata was queried, no SQL applied to a real project, no Auth users created, no email sent, no deployment, commit or push occurred.

## Inspected and changed

Inspected Git status, staging startup/configuration, registration and invitation service/SQL, auth session middleware, employee access checks, connection pool, prior reports and integration fixtures. Existing uncommitted and untracked changes remain.

Added `supabase/proposals/employee_auth_link.sql`, `supabase/proposals/employee_auth_link_preflight.sql`, `backend/src/registration-bootstrap.js`, `backend/test/registration-bootstrap.test.js`, `backend/integration/employee-auth-link-schema.js` and this report. Updated `backend/src/server.js` to provide the shared limiter and server-only identity adapter when registration is explicitly enabled.

## Link schema and migration order

Code and disposable fixtures expect `public.employee_auth_link(auth_user_id UUID, employee_id CHAR(8), created_at TIMESTAMPTZ)`, with a unique Auth identity, unique employee, and foreign keys to `auth.users(id)` and `public.employee(employee_id)`. Login joins the link to an active employee and derives role from the database. Approval and invitation acceptance insert a link; neither derives role from the applicant. The new proposal creates these constraints and timestamps, enables RLS, revokes privileges from PUBLIC/anon/authenticated and adds no browser policies. Primary/unique constraints supply indexes. It does not grant a server role access; select narrow privileges separately.

**Production metadata was not queried.** The actual table may already exist or differ. The proposed SQL is for an empty, explicitly identified staging schema only; it deliberately fails if the table exists. The read-only preflight queries list metadata, constraints, indexes, RLS, policies and grants without printing IDs. If an object exists, stop; compare definitions and review any drift or duplicate/orphan counts with an administrator. Do not drop or replace links. No automated data migration is supplied.

Suggested order, after separate review: inspect target and preflight; install the approved initial business schema if empty; install the new account-link proposal only when absent; separately review backend grants and create a synthetic manager/link; install employee_registrations.sql and registration_rate_limit.sql; optionally install employee_invitations.sql if that feature is approved. Dependencies include Supabase auth.users, public.employee and Supabase roles. The registration service checks active employees and manager authorization under its transaction lock; link insert and approval update commit together. Verify intended employee rows and foreign keys in staging before enabling. The schema proposal was tested only in disposable PostgreSQL-compatible fixtures.

## Limiter and identity adapter

On normal server startup, `registrationOptions` defaults to disabled. When explicitly enabled it requires `SUPABASE_SECRET_KEY`, constructs a backend-only Supabase admin client with session persistence and refresh disabled, injects the existing read-only UUID identity adapter and the shared PostgreSQL limiter, and requires the limiter. Store errors produce a safe 503. The application checks confirmed email, matching identity, manager permissions and employee eligibility at approval. Two Express instances shared a limiter in disposable PGlite; independent networked PostgreSQL sessions and real provider behavior remain unverified. Direct Supabase signup and general IP throttling still need shared edge/provider protections.

## Staging status and limitations

Phase 3G staging `.env` isolation and distinct project-ref checks remain. **Staging startup still intentionally fails even with valid-looking configuration.** Hosted origin routing, external bind/port, callback/API validation, hosted shared limiter deployment and integration of the identity adapter into a reviewed staging bootstrap are not complete. The existing validation does not prove that keys/credentials belong to the declared project. Do not deploy or claim a successful mock/live staging startup. Registration is disabled by default; invitations remain disabled by default.

## Tests

Backend unit tests 42 passed; frontend tests 31 passed; frontend build passed; registration integration 16, invitation HTTP 12, invitation service 13, employee 10, customer 13 and two-instance limiter 1 passed. Counts include parent tests where applicable. A separate proposed link-schema test checks both uniqueness directions, foreign keys, RLS and browser grants; see final test result. Tests use synthetic users and disposable databases. Real signup, confirmation emails, application DB role grants, staging startup and live auth are not verified.

## First manual staging setup, after approval

1. Create a separate Supabase staging project and verify its project reference differs from production. Do not copy production business data.
2. Review and run the read-only preflight script in the intended project. If a link table exists, stop and investigate rather than running the CREATE proposal.
3. Review the initial schema, new link schema, registration and limiter proposals, FK/unique indexes, RLS and server-role grants. Apply only approved scripts to the verified empty staging project in the order above. These are future manual actions; none ran here.
4. Create only approved synthetic manager data and a verified staging Auth-to-employee link using a separately reviewed process. Confirm the real Auth user and employee exist before linking.
5. Complete the remaining staging runtime/hosting and credential configuration work, then test feature-disabled login and controlled signup/approval with an authorized test mailbox. Keep production unchanged.
6. Disable registration and preserve records for investigation on failure; never automatically delete Auth users or drop tables. See the Phase 3G staging report for detailed callback, anti-abuse and rollback requirements.
