# EggTrack Phase 3F — employee self-signup and manager approval

Implementation and isolated verification: December 11, 2026, Asia/Manila. **Signup and approval are disabled by default. No live Supabase account or database changes were made.**

## A. Files changed during Phase 3F

Updated:

- .env.example — EGGTRACK_REGISTRATION_ENABLED=false placeholder configuration.
- backend/package.json — verify:registrations test command; no dependency changes.
- backend/src/final-api.js — mount exact registration routes before the business employee-link gate.
- backend/src/server.js — explicit registration feature flag; no live adapter construction.
- frontend/src/api.js — import early signup-callback scrubbing.
- frontend/src/main.js — conditional Create Account link, dedicated registration startup, pending login handoff and verified authorization handoff.
- frontend/src/employees.js — registration-review panel and cleanup.
- frontend/src/style.css — targeted form/review spacing and wrapping.
- docs/EggTrack_Final_API_Design.md — current registration contracts.

Added:

- backend/src/employee-registrations.js — request/approval state machine and transactional account linking.
- backend/src/registration-routes.js — feature gate, request limits, validation and private routes.
- backend/src/registration-admin.js — replaceable read-only UUID lookup adapter.
- backend/test/registration.test.js — disabled safety, HTTP validation and adapter tests.
- backend/integration/registrations.js — lifecycle, authorization, SQL constraints, failure and concurrency fixtures.
- backend/integration/registration-ui.js — built browser → Express → disposable PostgreSQL plus fake provider.
- frontend/src/registrations.js — signup and applicant request/status interface.
- frontend/src/registration-callback.js — dedicated signup callback handling.
- frontend/src/registration-review.js — manager review/selection/approval/rejection.
- frontend/test/registration.test.js — validation, availability and callback tests.
- supabase/proposals/employee_registrations.sql — additive, unapplied journal proposal.
- docs/EggTrack_Phase3F_Registration.md — this report.

Existing invitation sources/proposal, business schemas, customer CUS-0000 and real Farm Manager credentials/account/links were untouched. Other preexisting working-tree changes remain. No reset, commit, push, dependency installation, MongoDB work or deployment occurred.

## B. Employee registration UI

The existing login screen displays Create Account only when the backend public capabilities endpoint explicitly reports enabled:true. /register shows disabled information otherwise, and never contacts Supabase signup while unavailable. The enabled form contains first name, last name, email, password and confirmation only. Names accept 1–20 Unicode code points without control characters; email follows existing ASCII/254-character validation; password must be at least eight characters and match confirmation, plus configured Supabase rules.

The browser calls Supabase auth.signUp with names as untrusted display metadata and a fixed same-origin /register/confirm callback. No position, status or employee selection is offered. Duplicate submission is guarded, fields are labelled, errors use live status/alert regions, and password fields clear after submission. Generic check-email feedback avoids confirming whether an email account exists. No employee or account link is created by signup. Provider email confirmation must be enabled before activation.

## C. Registration lifecycle

1. Pending email verification lives in Supabase and the check-email UI. There is no approval-eligible application journal row yet.
2. The signup callback removes secrets/errors/codes from the URL before SDK construction. A type=signup fragment establishes its Supabase session through setSession; a code branch uses SDK exchange and requires the original PKCE verifier. Browser fixtures verified the fragment flow, not real provider links or code exchange.
3. A verified recipient explicitly submits Request employee access. The backend trusts its server-verified Auth UUID/confirmed email, accepts only names, and creates a pending request.
4. One request per Auth UUID is permanent/idempotent: identical repeats return the existing request; changed input conflicts. The applicant can read only their own status.
5. An authorized manager approves or rejects once. Decisions record manager employee ID, time and selected employee for approval. Rejection grants no access. Repeat decisions conflict; replaying a rejected request never reopens it.

Cancellation, expiration, correction/appeal and reapplication are not included. They need a separate reviewed lifecycle/audit design. Auth identity, employee profile, registration request and account link remain distinct records.

## D. Manager review controls

Employees includes Registration review, a status selector (pending/approved/rejected), refresh, submitted names/email and review actions. Lists return at most 100 rows in the chosen state and identify this bound. The manager explicitly selects an existing active nonmanager employee from the existing bounded employee list. Names are never automatically matched. The manager can create a profile through the existing form, then refresh/review again; activation remains a separate existing employee correction.

Approval confirmation includes the verified email and chosen employee ID. Rejection also requires confirmation. Duplicate decisions are guarded. Final status is visible through the selected status list. No approval request contains a role/status change. Farm Manager targets are deliberately excluded: privileged login provisioning requires a separately reviewed administrator-controlled path.

## E. Secure linking

An initial manager authorization check precedes external lookup. The server-only adapter reads the precise Supabase user UUID; missing, unconfirmed, changed-email, wrong-ID or unavailable results cannot approve. No email search, user creation, password update or user mutation occurs in the adapter.

After lookup, a transaction takes the same advisory lock used by employee administration and invitation acceptance. It rechecks the active manager, pending journal, verified identity snapshot, selected employee's Active status/recognized nonmanager role, absence of an existing link for either side and absence of a live open invitation for that employee/account/email. The optional invitation table is checked only if installed, so registration does not require its migration.

The account link INSERT and approved journal UPDATE commit together or roll back together. Unique Auth identity/employee constraints prevent competing mappings. Roles come from the unchanged employee record. Fresh /api/users/me verification precedes protected UI; inactive or invalid links remain denied. An invitation accepted first also blocks conflicting registration approval through the existing link checks. Revoking an open invitation is deliberate and separate from approval.

## F. Migration proposal and compatibility

supabase/proposals/employee_registrations.sql creates only public.employee_registration. It has a UUID primary key, unique Auth UUID FK to auth.users, names/verified-email snapshot, checked pending/approved/rejected states, timestamps, deciding-manager employee FK, optional approved-employee FK, a unique approved employee index and review index. State/decision CHECK constraints enforce coherent metadata. RLS is enabled, privileges are revoked from PUBLIC/anon/authenticated, and no client policies are added.

Dependencies are auth.users, the existing employee schema and reviewed UNIQUE(auth_user_id)/UNIQUE(employee_id) constraints in employee_auth_link. The SQL installed successfully in disposable PostgreSQL and the tests verified RLS/no browser privileges. It is not a repeatable migration and was never executed live. Existing ten business tables and their stock model are unchanged.

Before applying anywhere, approve narrow backend journal/link/employee grants, retention, Auth deletion/restrict behavior, existing account-link constraints and audit requirements. One terminal journal per identity/approved employee intentionally prevents automatic reassignment; account replacement requires private administrator review.

Rollback activation: set EGGTRACK_REGISTRATION_ENABLED=false and restart, preserving journal rows, Auth users and links for audit. Profile management and existing linked login remain available. Do not automatically drop the table or unlink approved employees. Any later schema removal needs separate dependency/data approval; this proposal contains no destructive rollback SQL.

## G. Authorization and abuse safeguards

- Existing Supabase session verification is reused. Registration/own-status exceptions accept verified identities but do not pass the ordinary farm employee-link gate.
- Applicants never supply identity email/UUID, employee ID, position or employment status to request creation. Names/metadata carry no authorization authority.
- Only Active linked Farm Managers list/decide; self-approval is denied defensively even for an artificially seeded manager request. No role mutation or Farm Manager approval target is allowed.
- Provider checks use an injected, bounded, read-only adapter; private provider errors are replaced with safe messages. No admin client/key is configured in the browser or normal startup.
- Parameterized SQL, 4 KB JSON limits, exact body/query fields, UUID/employee ID validation, transactional locking/rollback and uniqueness remain enforced.
- Submission is limited to five authenticated attempts per identity per 15 minutes with Retry-After, plus the existing 120/minute/IP limiter and durable one-request uniqueness. The attempt limit is process-local and resets on restart; multi-instance/persistent limits need infrastructure review.
- Direct Supabase signup bypasses Express throttling. Supabase signup/mail limits, CAPTCHA/anti-abuse and sender policy must be reviewed before activation; a disabled UI is not a provider-wide signup prohibition.
- No passwords/tokens are written to localStorage or application PostgreSQL. SDK sessions remain tab-scoped sessionStorage, as in Phase 3E. Same-origin script access remains a limitation; no new third-party scripts were introduced.

## H. Actual automated results

| Command | Result |
|---|---|
| npm.cmd test --prefix backend | 39 passed, 0 failed |
| npm.cmd run verify:registrations --prefix backend | 16 passed, 0 failed |
| npm.cmd run verify:invitation-http --prefix backend | 12 passed, 0 failed |
| npm.cmd run verify:invitations --prefix backend | 13 passed, 0 failed |
| npm.cmd run verify:employees --prefix backend | 10 passed, 0 failed |
| npm.cmd run verify:customers --prefix backend | 13 passed, 0 failed |
| npm.cmd test --prefix frontend | 31 passed, 0 failed |
| npm.cmd run build --prefix frontend | Passed |

Integration counts include their parent test. Frontend totals retain historical prototype domain/storage tests as well as active UI/API checks. The registration suite covers duplicate/concurrent creation, confirmed-email enforcement, forged fields, pending farm denial, manager/staff/self permissions, rejection, provider changes/failures, inactive/conflicting links, manager demotion/target inactivation during lookup, atomic rollback, concurrent approvals, invitation conflicts, throttling and disabled compatibility. Tests use disposable fixtures; no live verification/configuration commands were run.

An initial validation fixture hit the intentional five-attempt throttle; its setup was corrected to isolate those cases. An initial browser Auth fixture omitted the error-code response exposure expected by the SDK; its mocked response was corrected. Final results above are passing results, not those failed attempts.

## I. Browser integration

- node backend/integration/registration-ui.js: passed.
- node backend/integration/invitation-ui.js: passed.
- node backend/integration/employee-ui.js: passed.
- node backend/integration/customer-ui.js: passed.

The registration browser test uses the installed Supabase SDK, actual built frontend/Express/service and disposable PostgreSQL. Fake signup creates only fixture Auth rows; password/email confirmation behavior and read-only provider lookup are mocked. Unexpected external traffic is aborted. No real email or provider account is used.

Verified: form/password validation, duplicate submit prevention, email-confirmation denial, explicit verified request, pending reload, no protected navigation, manager review/employee selection/cancel-confirm approval, exactly one link, final state, applicant authorization refresh, ordinary login/logout after approval, rejected login status, inactive-approved denial and default-disabled signup. The fixture deliberately omits the optional invitation journal, proving independent migration compatibility. Other scripts verify invitation acceptance and employee/customer/farm regressions.

Signup and manager-review layouts were checked at 1366, 768 and 390 pixels without page overflow. Mobile screenshots were visually inspected. Browser runtime errors were zero. Password/token fields were asserted absent from Express POST bodies, localStorage was empty, passwords were absent from sessionStorage and callback tokens were removed from the address.

## J. Live limitations and password recovery review

Real Supabase signup, confirmation email delivery/consumption/expiry, real callbacks, SMTP, production approval and live provider lookup are not verified. No real users, employees, account links or private configuration were modified. No migration was applied. The normal server has no live registration identity adapter; setting the flag alone fails safely rather than enabling approval. The default remains EGGTRACK_REGISTRATION_ENABLED=false.

Provider lookup and PostgreSQL cannot be one distributed transaction. Approval verifies identity immediately before locking/rechecking application state, but provider state can change afterward. Deleted identities are additionally constrained by the Auth FK; ongoing session and employee verification remains essential. PGlite concurrency tests do not prove separate-session networked PostgreSQL lock behavior.

Password recovery is incomplete. The active main.js login has no reset-email request, dedicated recovery callback or password-update screen. The older unused loginScreen.js has only a Forgot password button. Invitation setup handles type=invite only; signup handles type=signup only. Neither should be reused blindly for recovery.

Proposed future recovery: generic/non-enumerating reset request via Supabase resetPasswordForEmail with an approved fixed HTTPS /account/recovery callback, provider throttles/CAPTCHA, explicit recovery session handling and early secret scrubbing, authenticated updateUser({password}) with confirmation/configured rules, then deliberate normal sign-in/session handling. Recovery must never create an employee/link or change a role, and pending/rejected/inactive accounts must retain their authorization restrictions. Test expired/replayed/wrong callback types and network failures with fixtures before separate staging approval. No recovery feature was implemented in Phase 3F.

## K. Required steps before activation (not executed)

1. Keep production signup/invitation flags false. Approve an isolated staging Supabase project, synthetic staff and a controlled mailbox; do not use the production manager for onboarding tests.
2. Review and explicitly approve the new proposal, dependencies, grants, retention, terminal-state rules, nonmanager target restriction and link constraints. Apply it only to approved staging, verify RLS/no browser policies, and leave the ten business tables unchanged.
3. In a separately reviewed change, construct a server-only staging admin client with session persistence/refresh disabled. Wrap auth.admin using createRegistrationIdentityAdapter and inject identityProvider into createFinalApp(...,{registrations:{enabled:true,identityProvider}}). Its key belongs only in server configuration. No admin account-mutation adapter is needed for approval. Current server.js deliberately does not implement that bootstrap.
4. In staging Supabase Auth, require email confirmation and review signup permission, SMTP/sender, password rules, email/signup limits and CAPTCHA. Configure the exact HTTPS staging /register/confirm callback and site URL. Preserve the provider confirmation URL in the email template. Do not broaden invitation callbacks or automatically confirm users.
5. Serve /register, /register/confirm and /register/status through the SPA fallback, with same-origin /api proxying and HTTPS. Redact request headers, provider tokens/passwords and confirmation URLs from logs/analytics; do not install third-party scripts on callbacks.
6. Run every command in sections H and I. Only after the reviewed adapter/migration/configuration exists, enable EGGTRACK_REGISTRATION_ENABLED=true on staging and restart. Merely changing the current flag is insufficient and intentionally fails startup.
7. Privately perform one controlled staging signup and actual email confirmation. Verify no employee/link before approval, a pending-only status after verified request, and 403 on business routes. Privately verify the applicant identity before explicitly selecting a synthetic employee and approving. Confirm /api/users/me returns that employee's unchanged role, then exercise logout/fresh login, rejection and inactive denial. Inspect real provider failure and open-invitation conflict recovery.
8. Record evidence without passwords/tokens. Roll back staging activation by setting the flag false/restarting; preserve records and existing employee links. Production activation requires a separate explicit decision after staging evidence and recovery/operational review.

Provider references: [Supabase signup](https://supabase.com/docs/reference/javascript/auth-signup), [password authentication/recovery](https://supabase.com/docs/guides/auth/passwords), [authenticated account updates](https://supabase.com/docs/reference/javascript/auth-updateuser). These describe provider APIs, not proof of a live EggTrack result.

## L. Next milestone

Review the registration migration, permissions, anti-abuse controls and server-only staging identity adapter, then perform a separately approved controlled staging onboarding test. Plan password recovery as its own small milestone. Do not begin customer signup, MongoDB reporting, production activation or deployment in Phase 3F.
