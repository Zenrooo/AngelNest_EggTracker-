# EggTrack Phase 3G — staging preparation

Prepared locally on December 11, 2026. No staging project, hosted service, SQL execution, real Auth user, email or production data change was made. **This is preparation, not a deployable staging release.**

## A. Repository inspection and changes

Inspected the current Git worktree, backend/src/{server,env,database,final-api,session,registration-admin,registration-routes,employee-registrations,employee-routes,invitation-routes,employee-invitations}.js, frontend/{index.html,src/main.js,src/api.js,src/registrations.js,src/registration-callback.js,src/invitation-callback.js,vite.config.js}, package scripts, the registration and invitation SQL proposals, prior Phase 3F report and integration/browser tests. Only placeholder configuration was read; private .env values were not printed or used to connect.

Added: backend/src/staging-config.js, backend/src/registration-rate-store.js, backend/test/staging-config.test.js, backend/integration/registration-rate.js, supabase/proposals/registration_rate_limit.sql, backend/.env.staging.example, frontend/.env.staging.example and this document. The staging examples may be excluded by existing .gitignore rules; do not force-add real environment files.

Modified backend/src/env.js, backend/src/server.js and backend/src/registration-routes.js. Local behavior and the existing invitation/registration workflow are preserved. No package dependency was added.

## B. Git status

The existing checkout already contained many modified and untracked Phase 3D–3F files and other user files before this task. Those changes remain. Run `git status --short --untracked-files=all` from the project root to see the complete current list. No reset, commit, push, file deletion or schema application was performed.

## C. Registration migration review

employee_registrations.sql has a UUID primary key; unique Auth UUID referencing auth.users; employee FKs for decision-maker/approved employee; pending/approved/rejected consistency checks and timestamps; unique approved-employee and state/time indexes; RLS enabled; and revoked public, anon and authenticated privileges with no browser policies. It preserves one journal per Auth user, so identical retries are idempotent, changed requests conflict, and rejected requests do not silently reopen. A separately reviewed privileged backend role needs explicit grants; owner/BYPASSRLS behavior must never be mistaken for browser authorization.

The application uses a common transaction advisory lock, checks manager role and active status again after provider lookup, checks the selected employee is active and recognized, prohibits Farm Manager targets, rejects self-approval and conflicts, and inserts the employee link and decision metadata in one transaction. Existing tests cover competing decisions, rollback and invitation conflicts. The provider lookup is external to PostgreSQL; identity can change between lookup and commit, and this residual race cannot be eliminated by the current app transaction.

**Critical staging dependency:** no authoritative migration creating `employee_auth_link` was found in the repository SQL. Tests create fixtures with an Auth UUID primary key and unique employee FK; those fixtures are not proof of the actual live table or a deployable migration. Before installing registration, separately review and prepare a staging link-table migration requiring unique auth_user_id, unique employee_id, correct Auth/employee foreign keys, RLS and restricted grants. Verify manager seed and identity mapping without copying live records. The ten-table initial schema does not create this table.

The one-approved-registration-per-employee index and unique Auth identity preserve current decisions but intentionally complicate future account replacement, rejection appeals and retention/deletion. No correction to the existing proposal was made; those operational rules require review.

## D–F. Proposed staging architecture and identity

Browser → HTTPS frontend hosting with `/api` reverse-proxy → hosted Express → a **separate staging** Supabase Auth and PostgreSQL project. Same-origin `/api` avoids cross-origin browser requests. A host serving frontend and backend separately must provide a secure same-origin reverse proxy with callback fallback; there is currently no production proxy configuration in the repo. Do not assume Vite dev/preview proxy is a hosted production proxy.

Current frontend entrypoint frontend/index.html loads frontend/src/main.js. Express entrypoint backend/src/server.js currently binds 127.0.0.1; PORT defaults to 3000. It does not serve the production frontend. `GET /api/health` is a process liveness response, not proof of DB/Auth health. Pool uses TLS verification and max 3 connections **per instance**, ten-second connection/statement timeouts, session pooler port 5432. Budget aggregate pool connections across replicas.

Frontend placeholders: VITE_SUPABASE_URL and VITE_SUPABASE_PUBLISHABLE_KEY only. Browser requests relative `/api`; signup callback is the current frontend origin plus `/register/confirm`. Hosting must route `/register`, `/register/confirm`, `/register/status` and `/invite/accept` to index.html. Existing sessions use tab-scoped sessionStorage, not cookies; Supabase SDK holds tokens there. No secret/database key belongs in a VITE variable or browser bundle.

Backend placeholders in backend/.env.staging.example: EGGTRACK_ENVIRONMENT=staging, distinct STAGING_SUPABASE_REF and PRODUCTION_SUPABASE_REF, STAGING_FRONTEND_ORIGIN, SUPABASE_URL, SUPABASE_PUBLISHABLE_KEY, DATABASE_URL, PORT, and disabled EGGTRACK_REGISTRATION_ENABLED / EGGTRACK_INVITATIONS_ENABLED. DATABASE_CA_CERT is optional when necessary for verified TLS. A future reviewed server-only admin credential is required for manager identity lookup; no live admin client or credential bootstrap was implemented. The adapter accepts only a server-side SDK admin object, uses UUID lookup and strips response details. Applicant sessions are verified server-side and confirmed email is checked again on approval.

When EGGTRACK_ENVIRONMENT=staging, backend skips the local root .env and validates the declared project refs, staging Supabase URL, session-pooler username/host, public origin and presence of a public key. Equal production/staging refs are rejected. **Even valid-looking staging configuration then deliberately aborts startup**: hosted network binding, routing, explicit server-only adapter bootstrap and limiter enforcement need review first. Checks cannot prove that a user supplied the true production ref or that opaque keys belong to the declared project; verify both projects and keys independently. This is not deployable configuration. Local startup without staging mode is unchanged.

For cross-origin hosting, explicit allowlisted HTTPS origin, OPTIONS/preflight, authorization header handling, appropriate Vary: Origin, no wildcard credentials and reviewed proxy trust would need implementation and tests. Current server has no CORS configuration. Prefer one public origin; do not turn on broad CORS. Callback allowlists and signup origin must match the staging URL.

## G. Email confirmation and recovery

Signup calls Supabase auth.signUp and requests `/register/confirm` on the current browser origin. The callback strips credentials/errors before SDK initialization and handles type=signup fragment sessions. Its code exchange requires an original PKCE verifier; a real email/link across browsers has not been verified. Pending users can submit a verified request and see pending/rejected status; approval requires a fresh database identity read. Invitations use a separate type=invite callback. Normal logout/login and same-tab restoration passed fake-provider browser tests. Invalid/expired behavior is only fixture-tested. Full password recovery remains a separate unimplemented milestone.

In the future staging Supabase dashboard, configure the HTTPS Site URL and exact allowed callback destinations, keep Confirm email enabled, verify the confirmation template retains the redirect and review expiry. The built-in email sender is intended for testing: Supabase currently documents two emails per hour per project and delivery only to addresses on the organization's team. See [Supabase testing Auth flows](https://supabase.com/docs/guides/auth/testing-auth-flows). A custom domain or paid SMTP is not required for this preparation; confirm an authorized team mailbox for the eventual controlled test.

## H. Shared throttling and remaining abuse controls

Existing local registration throttling and general IP limiting are process-local. New registration-rate-store.js uses PostgreSQL's clock and atomic INSERT ... ON CONFLICT row locking to share five submissions per Auth identity per 15 minutes across instances; the counter saturates at six. The new SQL proposal enables RLS and denies browser roles. It requires reviewed backend-only privileges, storage/retention and cleanup. Auth user deletion cascades its counter. A supplied shared limiter failure returns 503 and blocks requests; `requireSharedRateStore` rejects missing injection.

Two independent Express app instances were exercised against one disposable PGlite database; a sixth combined request returned 429 and store failure returned 503. This tests independent application instances, but PGlite is not separate networked PostgreSQL sessions: repeat parallel and failure tests with an isolated staging PostgreSQL service before use.

**Not wired into normal server startup.** Local tests still default to the original per-process limiter; staging is blocked from startup. Hosted activation must inject createRegistrationRateStore(db), set requireSharedRateStore:true, and test the actual role/availability. This limiter covers authenticated registration POST only. It does not limit direct public Supabase Auth signup, other endpoints, distributed anonymous traffic or the general process-local IP limiter. Configure shared edge/IP limiting, Supabase Auth rate limits, CAPTCHA and proxy trust separately before exposure; never trust arbitrary forwarded IP headers.

## I. Hosting and readiness

Render can host Node web services and provides a provider URL without a purchased domain. Its web service expects a configurable PORT and binding to 0.0.0.0; EggTrack currently binds loopback and is not ready as-is. Its free service may spin down after 15 minutes of inactivity and use an ephemeral filesystem. See [Render web services](https://render.com/docs/web-services) and [Render free service limits](https://render.com/docs/free). Provider settings and pricing may change; review at activation time. No Render-specific files or resources were created.

Suggested commands after staging support is implemented: `npm.cmd test --prefix backend`, `npm.cmd test --prefix frontend`, `npm.cmd run build --prefix frontend`, and the integration commands below. The frontend build currently emits frontend/dist; use clean installed dependencies and a documented lockfile policy. Backend `npm.cmd start --prefix backend` is a local command today. Never upload the private .env, CA private material, or service key into frontend assets or Git. Keep TLS and hostname verification enabled.

Before any hosted exposure implement and test: fail-closed deployment mode selection, staging ref/key correspondence, explicit externally reachable bind/PORT, origin routing or narrowly scoped CORS, secure admin-client injection, shared rate-store wiring, exception-safe logging/redaction, trusted proxy policy, callback routing/allowlist, isolated schema and synthetic seeding. Verify the application identity and roles using staging; do not reuse production credentials or real farm data. A simple flag change cannot activate this code.

## J. Actual verification

| Check | Result |
|---|---|
| Backend unit tests | 41 passed |
| Frontend unit tests | 31 passed |
| Frontend production build | passed |
| Registration integration | 16 passed |
| Shared rate-limit integration | 1 passed |
| Invitation HTTP / service integration | 12 / 13 passed |
| Employee / customer integration | 10 / 13 passed |

Counts include parent tests where applicable. The backend startup test verifies missing staging configuration exits before listening and does not print credentials. A valid-looking staging configuration also deliberately fails pending hosted runtime. All integration results use fake Auth and disposable PostgreSQL. The registration, invitation, employee and customer browser integration scripts each passed, including fixture manager sign-in, signup/approval, invitation acceptance and existing farm workflows. No real email, live database, live user or deployment was tested.

## K. Explicit remaining blockers

1. Authoritative reviewed employee_auth_link migration and narrowly scoped grants, plus approved registration and shared-rate migrations.
2. Reviewed staging runtime/bootstrap, deployed HTTPS routing, server-only identity adapter, shared store wiring and fail-closed hosted mode.
3. Independent proof staging Auth URL, public key, admin key and DB pooler all target the intended separate staging project; project-ref checks are not sufficient proof.
4. Shared anonymous/IP abuse controls, Supabase signup limits/CAPTCHA, retention and multi-session PostgreSQL verification.
5. Actual controlled staging email, callback, manager approval and sign-in; built-in sender limitations apply.
6. Separate approval before creating any service, applying SQL, creating users or sending mail. Phase 3G does not authorize those actions.

## L. First manual staging setup — later, after approval

**Manual dashboard actions, when approved:**

1. In Supabase, create a new project named clearly as staging, separate from EggTrack production. Record the staging project reference privately and verify it differs from production.
2. Review the ten-table initial schema and its dependencies for the new empty project. Prepare/review the missing employee_auth_link migration; verify all FKs, uniqueness, RLS and server grants. Do not copy production rows.
3. After schema approval, apply only the required reviewed scripts in dependency order in staging: base schema, reviewed link migration, employee_registrations.sql and registration_rate_limit.sql. Apply the invitation proposal only if the separate invitation feature is approved. Verify tables, constraints, RLS, role privileges and reference data. These are future manual steps, not commands run in this task.
4. Configure staging Auth email confirmation and HTTPS Site URL/redirect allowlist for `/register/confirm`; verify the recipient is an organization team address for the built-in sender. Limit tests to fit the provider allowance.
5. In staging only, prepare one synthetic Farm Manager and reviewed Auth-to-employee link through a separately approved administrative procedure. Never put passwords or service credentials in this report, chat, frontend variables or Git.
6. Complete and review the blocked hosted runtime work from section K. Privately configure the staging host with server-only URL, publishable key, DB connection and admin credential; compare project IDs to your dashboard. Configure the frontend with the staging public URL/key only. Use a host-provided HTTPS URL; no custom domain is necessary.
7. With staging verified and explicit approval, enable only employee registration on staging. Check health and manager /api/users/me, then create one synthetic employee and one controlled test signup. Verify email privately, request access, check pending user gets 403 on farm operations, and review/approve using the manager. Sign in as the approved employee and check only the assigned role's permissions.
8. Use another controlled synthetic request to test rejection and ensure unlinked, inactive and unauthorized identities cannot approve or access business data. Check retry limits without unnecessarily consuming email allowance.
9. If a test fails, set staging registration false and restart. Preserve the journal/account links for investigation; do not drop tables or delete accounts automatically. Rollback of migrations/data needs a separate reviewed decision.

**Local commands only:** from `C:\Users\Zenro\CSSC21\AngelNest_EggTracker-`, run `npm.cmd test --prefix backend`, `npm.cmd test --prefix frontend`, `npm.cmd run build --prefix frontend`, `npm.cmd run verify:registrations --prefix backend`, and `node --test backend/integration/registration-rate.js`. These use local fixtures. They do not authorize or perform the manual dashboard actions above.
