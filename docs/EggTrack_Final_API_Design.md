# EggTrack aggregate farm API design

For the customer signup, storefront and staff order endpoints, see the [customer ordering integration](EggTrack_Customer_Portal_Integration.md). The earlier phases below describe the API at their respective milestones.


## Phase 3F employee self-signup and manager approval (current)

Implemented locally December 11, 2026. Both onboarding features remain disabled by default. This section extends the historical contracts below. See [Phase 3F implementation, migration, recovery and verification report](EggTrack_Phase3F_Registration.md).

Supabase Auth owns signup/passwords/email verification. Verified, unlinked users can request employee access through narrowly scoped authenticated routes before the ordinary employee-link gate. These routes grant no farm permissions. The existing employee_auth_link plus Active database employee/role remain the authorization authority. Signup metadata is display information, never role or employee-ID authority.

| Method and route | Request / permission | Success |
|---|---|---|
| GET /api/registration/capabilities | Public; no query parameters | 200 {enabled:boolean}; no Auth/journal access |
| POST /api/registration-requests | Verified Supabase session; {fname,lname} only | 200 {registration}; exact duplicate returns the existing request |
| GET /api/registration-requests/me | Verified Supabase session; own identity only | 200 {registration:null or own request,linked:boolean} |
| GET /api/employee-registrations?state=pending | Active linked Farm Manager; state may be pending, approved, rejected | 200 {registrations:[...],limit:100} |
| POST /api/employee-registrations/:id/approve | Active linked Farm Manager; {employee_id:"EMP-0002"} only | 200 {registration} with state approved |
| POST /api/employee-registrations/:id/reject | Active linked Farm Manager; {} | 200 {registration} with state rejected |

All lifecycle routes return 404 when disabled. Enabled private routes require the existing Bearer session verifier. POSTs require application/json, maximum 4 KB. Only the manager list accepts a query (state); other queries and extra body fields are rejected. Names are trimmed, 1–20 Unicode code points, with no control characters. The backend obtains confirmed email and Auth UUID from verified Supabase identity, not request JSON. No registration endpoint accepts passwords, applicant-selected roles/status/employee IDs, tokens in JSON, or callback URLs.

Safe request output: registration_id, fname, lname, email, state, requested_at, decided_at, employee_id. It excludes Auth UUID and provider details. The manager list is bounded to 100 records in the selected status; the UI explicitly identifies that bound. Ordinary employee/customer route responses are unchanged.

Email verification pending is a Supabase/UI state, not an approval-eligible database row. The proposed journal supports pending → approved or pending → rejected only. One durable request per Auth UUID; identical retries return the same row, changed data returns 409. Rejected requests remain rejected on replay. Cancellation, expiration, appeals and automatic reapplication are not implemented.

Approval performs a fresh, read-only server-adapter lookup of the exact Auth UUID, requiring an existing confirmed identity and matching stored email. It then rechecks manager permissions, pending state, Active nonmanager target and both account-link directions under the employee/invitation transaction lock. It never changes position/status. Self-approval, manager-role targets and open invitation conflicts are rejected. Account link insertion and decision metadata update are one transaction. Changed provider identities require private review; names/email are never used to select an employee automatically.

Expected errors: 400 invalid input/unsupported fields/query, 401 missing/invalid session, 403 email verification/manager/self-approval denial, 404 disabled/missing request, 409 closed/changed identity/link/invitation/employee conflicts, 413 body size, 415 media type, 429 request rate and sanitized 503 identity/database failure. Five authenticated submission attempts per identity in 15 minutes return 429 with Retry-After; this process-local throttle supplements the existing 120/minute/IP limit and permanent request uniqueness. It resets on process restart and does not protect direct Supabase signup; provider anti-abuse configuration is a separate activation requirement.

The login Create Account link appears only after explicit enabled:true. Disabled direct /register requests show an informational message. The /register/confirm callback scrubs tokens/codes/errors before SDK creation and establishes the signup session explicitly. Verified users submit their names for review. Unlinked login retains a pending/rejected status screen instead of reporting invalid credentials. Protected navigation is absent until /api/users/me authorizes the linked Active employee. Sessions continue using tab-scoped sessionStorage. Invitation callbacks and administration remain the alternative onboarding path.

EGGTRACK_REGISTRATION_ENABLED=false is documented in .env.example. The normal server has no live identity-admin adapter: setting only the flag fails safely at startup. The additive employee_registrations.sql proposal has not been applied to Supabase; tests installed it only in disposable PostgreSQL. No live signup, email, provider-admin operation, employee change or account-link write was performed.

## Phase 3E invitation interface and recipient setup (current)

Implemented December 11, 2026. Invitations remain disabled by default. This section extends the historical Phase 3D contract below; it does not activate a provider or apply the proposed journal migration. See [Phase 3E implementation, verification and staging guide](EggTrack_Phase3E_Invitations.md).

### Additional read contracts

| Method and route | Permission | Response |
|---|---|---|
| GET /api/employee-invitations/capabilities | Active linked Farm Manager | 200 {enabled:boolean}; works with the feature disabled without querying the invitation journal |
| GET /api/employees/:employeeId/invitations | Active linked Farm Manager; feature enabled | 200 {invitation:null or safe job,can_request:boolean,reason:null or code,actions:{revoke,retry,reconcile}} |
| GET /api/employee-invitations/:id/acceptance | Verified invitation recipient; feature enabled; existing employee link not required | 200 {invitation:{employee_id,state:"ready"}}; performs eligibility checks without writing a link or accepting the invitation |

These reads reject query parameters. Manager lookups retain 400/401/403/404/503 error handling. Acceptance preflight also returns 409 for eligibility/link/already-accepted conflicts and 410 for closed invitations. Latest status exposes no email, Auth UUID, password or provider response. Reason codes are INACTIVE_EMPLOYEE, ALREADY_LINKED, DELIVERY_LIMIT or OPEN_INVITATION. Actions are backend-computed hints; every mutation rechecks permissions and current state.

The existing POST routes and response structures remain unchanged. Recipient preflight and POST acceptance are the two exact exceptions to normal linked-employee authorization; both require a verified Supabase session and the service's exact UUID/confirmed-email/employee eligibility checks. The capabilities route is available while disabled but still authenticates and authorizes the manager; disabled lifecycle routes still return 404 before touching the journal.

### Browser flow

Employees → View / edit → Login invitation checks capabilities and then latest status. A request persists its normalized email and UUID idempotency key in sessionStorage before the first POST; a lost response, reload and deliberate same-request recovery reuse that key. There is no automatic resend. Only backend-authorized retry, reconciliation and confirmed revocation are displayed. Disabled invitations show an informational message and leave profile creation/correction functional.

The server administration adapter appends only the nonsecret invitation journal UUID to its fixed trusted HTTPS callback: /invite/accept?invitation_id=<uuid>. It never accepts a caller-supplied callback. The dedicated frontend entry scrubs provider tokens/codes/errors from the address before SDK initialization. An invitation fragment with type=invite explicitly establishes its Supabase session through setSession. Code callbacks are exchanged only through the SDK and require its original PKCE verifier; they are not the verified invitation delivery mechanism in this milestone.

The recipient preflight runs before displaying password setup and again before updating a password. Password updates use authenticated Supabase auth.updateUser({password}), followed by POST acceptance and GET /api/users/me. Existing-account private sign-in can complete eligible acceptance without changing the password. The backend remains authoritative for role/status and never receives a password or caller-selected role. Repeated acceptance is rejected. An already-linked recipient can return to the normal sign-in page.

Supabase SDK sessions now use tab-scoped sessionStorage, not localStorage. Reloading the same tab restores its session; closing it requires fresh sign-in. Old localStorage sessions are not imported. Pending-request metadata also uses sessionStorage and is removed on acknowledged creation. Password fields are cleared after submission. There is no public employee registration flow.

## Phase 3D secure invitation HTTP routes

Implemented against checkpoint 15186cb. The invitation HTTP layer is disabled by default. The feature mounts only its exact lifecycle paths before the ordinary employee-link middleware, and each enabled route uses the shared Supabase session verifier. Manager operations still use the Phase 3C service's transaction-time Active Farm Manager check. Only POST acceptance can complete without an existing employee link.

### Routes and request contract

All enabled routes require Authorization: Bearer <Supabase access token>. POST requests require Content-Type: application/json and bodies are limited to 8 KB. No invitation route accepts query parameters. Session verification precedes JSON parsing. Error responses use the existing {error:{code,message}} structure.

| Method | Route | Request | Permission | Success |
|---|---|---|---|---|
| POST | /api/employees/:employeeId/invitations | {"email":"employee@example.invalid"} plus UUID Idempotency-Key header | Active linked Farm Manager | 202 {invitation: ...} and Location |
| GET | /api/employee-invitations/:id | No body | Active linked Farm Manager | 200 {invitation: ...} |
| POST | /api/employee-invitations/:id/revoke | {} | Active linked Farm Manager | 200 {invitation: ...} |
| POST | /api/employee-invitations/:id/retry | {} | Active linked Farm Manager; proven pre-delivery failure only | 202 {invitation: ...} |
| POST | /api/employee-invitations/:id/reconcile | {} | Active linked Farm Manager | 202 {invitation: ...} |
| POST | /api/employee-invitations/:id/accept | {} | Verified invitation-bound recipient session | 200 {invitation:{employee_id,state:"accepted"}} |

No custom role, employee selection, password, session token, Auth UUID or callback URL is accepted in the JSON for acceptance or manager actions. They accept an empty object (or an empty body with JSON media type). The manager request accepts only email. IDs and the idempotency header are validated by the existing service.

A 202 indicates that the service processed the request and returns its current state; the caller must inspect state. It does not guarantee inbox delivery or automatic future reconciliation. Duplicate request keys with the same actor/employee/email replay the stored result without another provider call. Different request data with the same key returns 409.

Expected errors include 400 invalid input/JSON, 401 missing or invalid session, 403 denied manager/recipient, 404 missing invitation or disabled feature, 409 mapping/idempotency/accepted-state conflicts, 410 expired/revoked invitation, 413 oversized body, 415 unsupported media type, 429 rate limit and sanitized 503 provider/auth/database availability failure. POST request/retry/reconcile/revoke outputs are restricted to invitation ID, employee ID, state and expiration. Acceptance returns employee ID and accepted state.

### Narrow recipient acceptance

The recipient may be unlinked, so the exact acceptance route verifies their Supabase session independently of the normal linked-employee gate. The service then verifies the exact provider UUID, confirmed matching email, open/nonexpired invitation and Active employee. It inserts the existing account link and changes the journal state inside one transaction.

Phase 3D intentionally changes repeated acceptance to 409 INVITATION_ALREADY_ACCEPTED, as required by this milestone. Wrong identities remain denied. A conflicting account/employee mapping returns 409. Any failure during either acceptance write rolls back the account link and state together.

Unlinked recipients continue to receive 403 on normal farm routes. After successful acceptance, GET /api/users/me resolves the linked employee with the database role. A Farm Worker recipient still cannot access expenses or employee administration. Unsupported methods and neighboring paths do not receive the acceptance exception.

### Feature safety and activation

.env.example now documents EGGTRACK_INVITATIONS_ENABLED=false. Normal startup treats only the exact value true as enabled. With the feature off, every exact lifecycle route returns 404 before Auth or journal access. Existing login and business routes retain the shared session and employee checks.

createFinalApp(db,auth,{invitations:{enabled:true,admin:mockAdapter,clock}}) is used only by isolated tests. Enabling requires an explicit boolean and an explicit administrative adapter. server.js does not construct or inject a live admin client. Setting the environment flag alone therefore fails startup with a fixed configuration error instead of activating delivery. A future reviewed change must supply the server-only adapter after the live schema/callback/delivery review. This milestone added no real admin credential configuration and changed no private environment file.

### Abuse protection and migration review

The Phase 3C schema already enforces one open employee/email request and unique idempotency keys. Its self-access and account-link protections remain. Review found that a per-journal attempt limit alone could be evaded by revoking requests and creating fresh ones. Phase 3D adds a persisted budget of three reservations/delivery attempts in the preceding 24 hours across matching employee or normalized-email history. Revoked/expired/failed jobs continue to count. Exact-key replays do not count again. The same transaction lock serializes budget checks and claims.

The threshold of three attempts per 24 hours is an implementation choice requiring operational approval before live enablement. Exceeding it returns 429 INVITATION_RATE_LIMITED with conservative Retry-After: 86400. This is additional to the existing process-local 120-request/minute/IP limiter. Unknown outcomes cannot retry, and a proven not_sent retry remains capped at three total job attempts.

supabase/proposals/employee_invitations.sql remains an unapplied proposal. Two history indexes were added for employee/date and email/date budget queries. Its dependency order, constraints, indexes, RLS and denied authenticated access were exercised only in disposable PostgreSQL. Before live use, review narrow server-role grants, retention of the email-bearing journal, existing employee_auth_link constraints and database clock synchronization. The current server uses a privileged PostgreSQL connection, making application checks essential. Direct privileged writers must follow the locking protocol. Separate-session lock contention and actual provider behavior remain unverified.

### Phase 3D actual verification

- npm.cmd test --prefix backend: 36 passed.
- npm.cmd run verify:invitation-http --prefix backend: 10 passed including its parent.
- npm.cmd run verify:invitations --prefix backend: 13 passed including its parent.
- npm.cmd run verify:employees --prefix backend: 10 passed including its parent.
- npm.cmd run verify:customers --prefix backend: 13 passed including its parent.
- npm.cmd test --prefix frontend: 22 passed.
- npm.cmd run build --prefix frontend: passed.
- Existing employee and customer browser integration scripts: passed.

HTTP tests use actual Express and the invitation service with disposable PostgreSQL and mocked Supabase Auth/admin functions. They cover active manager requests, all other staff roles, missing/invalid sessions, inactive managers, matching and wrong invitees, unconfirmed/mismatched email, closed invitations, repeated acceptance, conflicting links, rollback after link insertion, concurrent idempotency, safe retry/reconciliation, persisted daily caps across an app restart, disabled routes and existing employee login. Unit HTTP checks cover disabled routes without journal/Auth calls, strict activation dependencies, invalid JSON/media type, extra body/query fields, body limits and sanitized Auth failures.

Browser regression checks passed employee/customer forms, role-specific navigation, login/sign-out, production, inventory, dashboard, walk-in/completed-online sales and expense corrections. No live invitations, users, employee data or links were used as write fixtures. Source review confirmed invitation modules contain no token/password/provider-error logging. No browser administration keys were added.

### Next reviewed milestone

Review the HTTP/state/migration contract and daily cap first. Then prepare the trusted HTTPS invitation acceptance/password-setup interface and server adapter configuration using a fake provider. Before any real activation, explicitly approve the journal migration/grants, fixed redirect allowlist, email templates and SMTP quotas, provider expiration/recovery behavior, existing-account reconciliation runbook, secret storage and live-delivery test scope. Preserve the default-off setting until those checks and approval are complete.

Phase 3D files are backend/src/session.js, backend/src/invitation-routes.js, backend/src/final-api.js, backend/src/server.js, backend/src/employee-invitations.js, backend/test/invitation-routes.test.js, backend/integration/invitation-http.js, backend/integration/invitations.js, backend/package.json, .env.example, supabase/proposals/employee_invitations.sql and this API document. Frontend source is unchanged; production build output was refreshed.


## Phase 3C invitation foundation (HTTP integration superseded by Phase 3D above)

Existing identity handling is reused conceptually and through the existing auth.getUser adapter: Supabase verifies the opaque access token; PostgreSQL employee_auth_link supplies the employee identity and role. The new service requires explicit database, authentication and administrative-adapter dependencies. It never loads .env or constructs an admin client. Phase 3D now provides default-off HTTP integration; normal startup has no live administrative adapter. The operational employee/profile/customer/sales endpoints retain their current behavior.

### Implemented components

backend/src/employee-invitations.js exports createEmployeeInvitations({db,auth,admin,clock,ttlMs}). Its independently testable methods are request(token,employeeId,{email},idempotencyKey), status(token,id), revoke(token,id), retry(token,id), reconcile(token,id) and accept(token,id). These service methods now back the explicitly enabled Phase 3D HTTP layer above.

Manager operations reverify the Supabase session and query an unambiguous Active Farm Manager mapping inside the same transaction lock used by employee administration. The target must be Active, have a recognized role and have no existing account link. Newly created Inactive employee profiles need a separate explicit manager activation before requesting an invitation under this eligibility rule.

Request validation requires EMP- plus four digits, a UUID idempotency key, and only an email field. Emails are trimmed, lowercased, ASCII, at most 254 characters, and checked for basic address syntax. Roles, status, employee IDs and Auth UUIDs are not accepted as invitation-body fields.

backend/src/invitation-admin.js wraps an explicitly supplied server-only Supabase Auth admin object. It calls inviteUserByEmail using a fixed trusted HTTPS callback, bounds provider waits and reads known accounts with getUserById. It never accepts a callback URL from an invitee. It strips provider error details. The real SDK-shaped adapter was exercised only with mocks. [Supabase invitation API](https://supabase.com/docs/reference/javascript/auth-admin-inviteuserbyemail)

### Workflow and failure handling

1. Select an active eligible employee. A verified manager requests an invitation with a stable UUID idempotency key.
2. Commit a sending journal row before calling the provider. Reusing the same key and payload returns its existing result. Reusing the key for different employee/email/requester data is a conflict. Unique open-employee and normalized-email indexes serialize competing invitations.
3. The adapter returns sent only for a successful provider response carrying a valid user UUID. Provider errors, existing-account errors, network failures and timeouts conservatively produce reconcile. The SDK adapter never claims that a failed external request definitely sent nothing.
4. Persist the known provider UUID and outcome. If the first journal write fails, attempt a conservative reconcile write. If both fail, report a safe 503, leaving the durable sending claim. Restart/replay cannot resend that operation.
5. A recipient completes the Supabase invitation/setup flow. Acceptance requires a verified Supabase session, confirmed matching email and the exact provider UUID already bound to this invitation. It requires an active target employee and an unexpired, open invitation. It accepts no role or employee selection from the recipient.
6. Insert employee_auth_link and mark accepted in one PostgreSQL transaction. Existing unique constraints reject either account-to-another-employee or employee-to-another-account conflicts. A failed write rolls back both changes. Phase 3D rejects repeated acceptance with 409 INVITATION_ALREADY_ACCEPTED. Permissions come from employee.position.
7. Reconciliation only looks up a known provider UUID. A matching confirmed account can recover a known outcome. An unknown UUID or unresolved delivery stays reconcile for private administrator review. The foundation has no email-based automatic discovery/relinking or manual account-attachment operation.
8. Retry is limited to three total attempts, within the original expiration, and only after a trusted replaceable adapter positively reports not_sent. The actual SDK adapter deliberately returns unknown for errors, so its uncertain outcomes cannot automatically retry. Sending or reconcile states require review.
9. Revocation closes application acceptance, even if an email is already in flight. Finalizing an external result cannot reopen a revoked journal. Expiration also blocks acceptance. A new idempotency key can reserve an eligible employee after the old journal has expired. Provider delivery/expiration behavior still requires live-project configuration review.
10. Revoking an unaccepted application invitation does not cancel a Supabase email token or delete an Auth account. The user may obtain an Auth session, but protected farm operations still reject an unlinked employee. An accepted account requires the existing separate employee-status administration. Inactivation blocks future protected requests.

Public service results expose invitation ID, employee ID, state and expiration. Email addresses, Auth UUIDs, idempotency keys, provider messages, passwords and tokens are excluded. The journal contains email as restricted personal data. It stores no passwords or invitation bearer links. Future HTTP error mapping must return only InvitationError status/code/message, with a generic fallback for unexpected exceptions.

### Migration proposal and rollback review

supabase/proposals/employee_invitations.sql proposes one employee_invitation table with foreign keys to target/requesting employees, unique idempotency key, bounded attempts, state/expiration constraints and partial unique indexes for open employee/email reservations. Existing employee and business schemas are unchanged by the proposal. provider_user_id is a journal reference, so expired/revoked historical jobs may record the same provider identity. The authoritative employee_auth_link constraints prevent duplicate live mappings.

The proposal enables RLS and revokes all PUBLIC/anon/authenticated table access. It creates no client policy and grants no browser access. Approve narrow server-role grants, journal retention/privacy, expiration and operational ownership before live deployment. A future deployment must also confirm the existing employee_auth_link primary key, UNIQUE(employee_id) and foreign keys match the inspected project.

The file is outside the automatic migrations directory and is not run by startup. It was executed only against disposable PostgreSQL test fixtures to check syntax, dependency order, uniqueness and access restrictions. It has not been applied to Supabase.

Rollback before activation is removing the unmounted modules and proposal. After an approved deployment, disable invitation endpoints/workers first, reconcile in-flight provider operations and export/restrict the journal for audit. Preserve employee_auth_link rows and operational records. Dropping the journal is a separately reviewed maintenance action after retention/reconciliation checks; code rollback cannot unsend an email.

### Enabling requirements and exact next step

The next step is a review of this migration, state machine and narrow HTTP acceptance design. Once approved, implement and test these routes against disposable data before live delivery:
- POST /api/employees/:id/invitations with manager authorization and an Idempotency-Key header.
- Manager-only invitation status, revoke, retry and reconcile routes under /api/employee-invitations/:id.
- POST /api/employee-invitations/:id/accept with an empty body, verified Supabase session and the service's exact account/email binding.

The acceptance route needs a dedicated session-verification stage because an invited user may still be unlinked. It must remain separate from the employee-linked gate protecting normal farm routes. This is a narrow setup operation, not a way to access business APIs without employee authorization. Test that an unlinked user can only accept their own pending invitation and cannot read farm data.

Before real invitations, approve the live migration/server grants, server-only admin credential configuration, fixed allowlisted HTTPS redirect and password-setup page, SMTP delivery/rate limits, Supabase invitation/token expiration and recovery behavior, and a reconciliation runbook for unknown outcomes. The application TTL defaults to one hour and is configurable from one minute to 24 hours in this foundation. Choose a production TTL consistent with the project's actual Supabase settings. The setup page must use the Supabase session/password update flow; passwords go to Supabase and are never stored in the journal. Existing-account conflicts need a private verified-account review process. Account-specific provider outcomes must not be exposed to an unauthenticated client.

### Phase 3C actual verification

- npm.cmd test --prefix backend: 32 passed.
- npm.cmd run verify:invitations --prefix backend: 13 passed, including its parent test.
- npm.cmd run verify:employees --prefix backend: 10 passed, including its parent test.
- npm.cmd run verify:customers --prefix backend: 13 passed, including its parent test.
- npm.cmd test --prefix frontend: 22 passed.
- npm.cmd run build --prefix frontend: passed.

Invitation tests use mocked administrative operations and the existing disposable PGlite installation. They cover authorization, inactive/linked employees, malformed requests, concurrent idempotency, email conflicts, confirmed/wrong/unconfirmed identities, atomic acceptance, existing login/role regressions, expiration, revocation while sending, restart recovery, retry limits and failed journal/link persistence. Adapter tests cover fixed callbacks, stripped outputs, errors and bounded timeouts. Real Supabase users, employee rows, account links, schema and invitation delivery were not modified.

Files added are backend/src/employee-invitations.js, backend/src/invitation-admin.js, backend/test/invitation-admin.test.js, backend/integration/invitations.js and supabase/proposals/employee_invitations.sql. backend/package.json adds verify:invitations. This API document records the design. Frontend source is unchanged; generated build output was refreshed.


## Phase 3B employee management frontend

Implemented a Farm Manager-only Employees page in frontend/src/employees.js, mounted through the existing main.js navigation and authenticated API wrapper. The list displays employee ID, first/last name, position and Active/Inactive status. Details load mname and contact_no only when opened. Non-managers see no Employees navigation and receive a denied-access screen for a direct #employees URL.

The backend currently returns a maximum of 500 employees and accepts no employee search parameter. Find in loaded employees is explicitly a client filter of that returned list, matching IDs, names, positions and status. Counts show matching versus loaded rows and warn when the API limit is reached. This filter cannot locate employees outside the returned list; server search/pagination is a future backend task.

Creation sends POST /api/employees with fname, lname, position, status and optional mname/contact_no. New forms default to Farm Worker and Inactive as a cautious implementation choice, and managers can explicitly choose other accepted values. The backend allocates the ID. Success shows the assigned ID and refreshes the list. A profile alone does not establish a login.

Corrections use PATCH /api/employees/:id and include only changed fields. Clearing optional middle name or contact sends null. Names are validated as 1?20 Unicode characters without controls, contacts as optional 11-digit strings beginning with 09, roles as the five exact backend positions, and status as Active or Inactive. Position/status changes prompt a native confirmation naming the affected employee and resulting access settings. Own position/status controls are disabled; the backend independently rejects self-access revocation. A successful self-name correction refreshes the sidebar name.

The account information note distinguishes the employee record, Supabase Auth identity and verified employee link. Link status is unavailable in existing API responses and is not inferred. Invitations remain planned. The page displays no passwords, Auth UUIDs, tokens or administrative keys.

Requests use the existing session and automatic bearer header. Create/correction controls are disabled while saving; repeated submits are ignored. Loading, empty, safe error/retry, success, no-change and refresh-failure states are supported. A 403 clears cached employee records and controls and refreshes the current identity. A demoted manager loses Employees navigation, while an inactive/unlinked employee returns to sign-in. Late responses after page disposal are ignored.

### Phase 3B verification

Executed successfully:
- npm.cmd test --prefix backend: 29 passed.
- npm.cmd run verify:employees --prefix backend: 10 passed including its parent.
- npm.cmd run verify:customers --prefix backend: 13 passed including its parent.
- npm.cmd test --prefix frontend: 22 passed.
- npm.cmd run build --prefix frontend: passed.
- node backend/integration/employee-ui.js: built frontend through actual Express and disposable PostgreSQL passed.
- node backend/integration/customer-ui.js: existing customer, production, walk-in/online sales, inventory, dashboard, expense correction/reload and login/sign-out browser regression passed.

The employee browser suite verified manager-only navigation, bounded filtering, empty results, profile creation, assigned-ID feedback, duplicate-submit prevention, partial correction, cancellation/acceptance of access-change confirmation, saved role/status values, self-access controls, refreshed own name, backend validation errors, loading, read retry, all four non-manager roles, demotion while the page is open, inactive manager sign-out, subsequent active login and explicit sign-out. Zero browser runtime errors were recorded. The test provider is a fixture; business operations use the real app and an isolated in-memory PostgreSQL engine.

Employees layout fitted 1366x768, 768x1024 and 390x844 with no document overflow. Desktop and mobile screenshots were inspected; wide tables scroll inside their container. Field labels, inline errors, aria-invalid, status/alert regions, keyboard filter submission and native confirmation dialogs are included.

Repeat browser checks after a frontend build using the two node commands above from the repository root. They reuse the existing .tmp/browser-qa Playwright and .tmp/pg-qa PGlite installations and installed Edge. Screenshots go to the Windows temporary directory. Live employee records, roles, Auth accounts and schema were not changed or used as write fixtures.

Files for Phase 3B are frontend/src/employees.js, frontend/src/main.js, frontend/src/style.css, frontend/test/employee.test.js, backend/integration/employee-ui.js and this API document. Generated frontend/dist output was rebuilt.

### Next reviewed milestone

Review the employee interface before expanding it. Future account invitations need the server-only provisioning orchestration, durable idempotency/reconciliation state, separately reviewed schema changes, allowlisted callback/acceptance handling, and provider failure tests described in Phase 3A. Existing profile data and employment status must remain distinct from account/link progress.


## Phase 3A employee administration

Previously the API listed employees and allowed a manager to replace four required profile fields through /users/:id. It lacked employee creation and partial corrections. Credentials and sessions belong to Supabase Auth; employee profiles and permissions belong to PostgreSQL.

### Implemented employee contract

| Methods | Routes | Permission and response |
|---|---|---|
| GET | /api/users/me | All recognized active linked employees; {employee: ...} |
| GET, POST | /api/employees or /api/users | Farm Manager only; list {users: [...]}, create {user: ...} |
| GET, PATCH | /api/employees/:id or /api/users/:id | Farm Manager only; {user: ...} |

The existing list projection retains employee_id, fname, lname, position and status, sorted by ID with a 500-row limit. Detail and mutation responses additionally include mname and contact_no. /api/users/me retains its existing authenticated identity fields and does not grant staff access to other employees.

POST requires fname, lname, position and status. Optional fields are mname and contact_no. Each supplied name is trimmed and must contain 1?20 Unicode characters without control characters. mname can be null; contact_no can be null or an 11-digit string beginning with 09. Optional omitted fields are null on creation. PATCH accepts any nonempty subset of the six profile fields, preserving omitted values. The former full fname/lname/position/status PATCH remains supported.

Only the exact roles Farm Manager, Farm Worker, Inventory Staff, Sales Staff and Accountant are accepted. Production Staff is a business description for Farm Worker. Status must be Active or Inactive with that capitalization. Client-supplied employee_id, auth_user_id, email, password, role or other fields are rejected.

Example POST /api/employees:
```json
{"fname":"Example","lname":"Worker","position":"Farm Worker","status":"Inactive"}
```

Illustrative 201 response, with server-assigned ID:
```json
{"user":{"employee_id":"EMP-0000","fname":"Example","mname":null,"lname":"Worker","position":"Farm Worker","contact_no":null,"status":"Inactive"}}
```

Example PATCH /api/employees/EMP-0002:
```json
{"contact_no":null,"status":"Inactive"}
```

IDs follow the installed EMP-0000 through EMP-9999 constraint. A transaction lock serializes administrative changes. Creation selects an available ID using parameterized INSERT/SELECT, with ON CONFLICT protection and bounded retry. Inside the lock, the caller's current active-manager status is read again before mutation. This prevents a queued administration request from retaining a role another administrator has just revoked. Manager self-demotion or self-inactivation returns 409 SELF_ACCESS_CHANGE. Updating names and optional fields on one's own record remains permitted.

Successful GET/PATCH returns 200; POST returns 201 and Location /api/employees/:id. Invalid profiles/IDs return 400 INVALID_EMPLOYEE, missing profiles 404 NOT_FOUND, missing/invalid sessions 401, denied roles/status/linkage 403, self-revocation or capacity conflicts 409, oversized bodies 413, incorrect media type 415, rate limiting 429 and unexpected database errors a sanitized 503. ID exhaustion returns EMPLOYEE_ID_UNAVAILABLE. Employee deletion and Auth provisioning have no implemented endpoint. Creating a profile does not grant a login until a separate identity link exists. Names/contact numbers need not be unique, so duplicate people require administrative review.

### Verified permissions

| Capability | Farm Manager | Farm Worker | Inventory Staff | Sales Staff | Accountant |
|---|---|---|---|---|---|
| Own verified identity | Yes | Yes | Yes | Yes | Yes |
| Employee list/details/create/correct | Yes | Denied | Denied | Denied | Denied |
| Customer ID/name list and search | Yes | Denied | Denied | Yes | Yes |
| Customer contact/details/create/correct | Yes | Denied | Denied | Yes | Denied |
| Production and inventory reads | Yes | Yes | Yes | Yes | Yes |
| Production creation | Yes | Yes | Denied | Denied | Denied |
| Production correction/removal | Yes, current-day rules | Denied | Denied | Denied | Denied |
| Sales/completed online order reads | Yes | Denied | Denied | Yes | Yes |
| Sale/completed online order creation | Yes | Denied | Denied | Yes | Denied |
| Sale cancellation | Yes, current-day rules | Denied | Denied | Denied | Denied |
| Expense list/detail/create/correct/replace | Yes | Denied | Denied | Denied | Yes |
| Expense deletion | Yes | Denied | Denied | Denied | Denied |
| Dashboard stock/production totals | Yes | Yes | Yes | Yes | Yes |
| Dashboard sales figures | Yes | Hidden | Hidden | Yes | Yes |
| Dashboard expense figures | Yes | Hidden | Hidden | Hidden | Yes |

All business requests verify the supplied Supabase bearer token with getUser, then load the employee through employee_auth_link. Status must be Active, role recognized and linkage unambiguous. Role/status changes are therefore effective on subsequent requests even if a previously issued token remains valid. Already-running business requests may complete. Staff permissions are enforced in Express. PostgreSQL uses a privileged server connection, so browser-user RLS identity is not automatically applied to server SQL. Direct privileged SQL writers must follow the same locking protocol.

### Read-only live inspection and isolated verification

The live employee table matches the original reviewed schema. employee_auth_link has auth_user_id UUID primary key, employee_id CHAR(8) NOT NULL UNIQUE and created_at timestamptz NOT NULL. Foreign keys reference auth.users(id) with ON DELETE CASCADE and employee(employee_id). Zero duplicate auth-user links were found by an aggregate read. No employee profiles, roles, links or Auth users were changed during this live inspection.

The user reports working Farm Manager website login and an independent successful Postman /users/me. Phase 3A uses isolated test Auth identities for role scenarios. These are evidence of application permission handling rather than live sessions for every staff role.

Executed npm.cmd test --prefix backend (29 passed), npm.cmd run verify:employees --prefix backend (10 passed including its parent), npm.cmd run verify:customers --prefix backend (13 passed including its parent), npm.cmd test --prefix frontend (18 passed) and npm.cmd run build --prefix frontend (passed).

The employee integration suite uses disposable PGlite PostgreSQL and reuses the existing .tmp/pg-qa installation or EGGTRACK_PGLITE_MODULE. It mirrors the live one-to-one linkage constraints against synthetic Auth users. It covers all five roles, dashboard field visibility, manager creation, both route aliases, partial and legacy corrections, validation, self-access protection, role/status changes, unknown/inactive/unlinked users, duplicate link rejection, safe errors, transaction-time manager revalidation, six concurrent creates and preservation of production, sales, expense, inventory and customer records. Separate-session contention on a live PostgreSQL server remains unverified.

### Phase 3A provisioning plan (foundation implemented in Phase 3C above)

An independently testable employee-profile foundation is complete. The external invitation orchestration needs a durable reconciliation record because Supabase Auth and PostgreSQL cannot share one transaction. A proposed additive provisioning-job/audit table needs a separate schema review and approval. No such migration or invitation code is included in Phase 3A.

Proposed components are backend/src/account-provisioning.js, a manager-only route POST /api/employees/:id/invitations, manager-only job status retrieval, reconciliation worker/script and isolated provider/database failure tests. The route would accept an email and idempotency key for an existing selected employee. New employee profiles can be created first with status Inactive through the implemented profile API. Preserve existing profile identifiers.

1. Verify the current manager, selected employee and contact email. Check for an existing employee link. Reserve a durable job for the employee and normalized email with a unique idempotency key. Serialize competing jobs for the employee. Commit the reservation before calling Auth.
2. Use a dedicated server-only Supabase admin client. Invite with auth.admin.inviteUserByEmail and a fixed allowlisted HTTPS return URL. The employee sets their own password through the invitation acceptance flow. Keep secret/service-role credentials in server configuration. Browser responses expose only safe job state and employee identity. Supabase documents that inviteUserByEmail sends an invitation link and that admin createUser belongs on the server. [Invite reference](https://supabase.com/docs/reference/javascript/auth-admin-inviteuserbyemail), [server account creation reference](https://supabase.com/docs/reference/javascript/auth-admin-createuser)
3. For an existing Auth account, require manager confirmation and provider-verified identity/email ownership. A matching display name or frontend-supplied UUID is insufficient. Reject accounts already linked to another employee. Preserve Supabase's account/email duplicate controls and the database's two unique linkage constraints. An identical completed job returns its prior result; a different employee/account pairing returns 409.
4. Record the verified provider user ID and reconcile the link in a short database transaction, rechecking employee/link conflicts and current authorization. Never overwrite an existing conflicting link. Activate a newly created inactive employee only through an explicit manager action after identity acceptance. An unlinked or inactive employee receives 403.
5. If invitation fails before account creation is confirmed, retain a failed/retryable job. If the request times out after the provider may have created/sent it, mark outcome unknown and reconcile with Auth before retrying. Retain the provider UUID once known. Avoid blind resend loops, email-only automatic relinking or automatic deletion of an existing Auth account.
6. If linking fails after an invitation succeeds, leave the account without application access and mark needs-reconciliation. A retry verifies that it is resuming the same job/account, then retries only the missing step. Report 202 for a pending job and a bounded, safe status response. Never report a completed invitation/link until both results are confirmed.
7. Test provider timeout, duplicate email/account, competing employee links, DB failure after invitation, replayed idempotency keys, inactive employees and role revocation using a fake provider and disposable PostgreSQL. Real invitation delivery and any live schema change require a reviewed next milestone.

### Phase 3A frontend plan (implemented in Phase 3B above)

Show Employees navigation to Farm Managers. Use the existing authenticated API wrapper for a list, detail form, create profile form and partial corrections. Show exact role/status choices, optional field clearing, server-assigned IDs, error/loading/empty states and save-in-progress protection. Explain that a created profile still needs a separately provisioned account. Show a confirmation when changing another employee's role or status, and explain the self-access restriction. The frontend should refresh its own role after administrative changes and clear protected data on denied access. Account invitation UI must wait for the provisioning workflow. Phase 3A adds no employee frontend.


## Phase 1 expense filtering

GET /api/expenses accepts optional query parameters. Authentication and the Farm Manager or Accountant role are required.

| Parameter | Validation | Selection |
|---|---|---|
| from | One real calendar date in YYYY-MM-DD, year 1900–9999 | expense_date >= from |
| to | Same date rules | expense_date <= to |
| category_id | One case-sensitive CT followed by two digits, such as CT02 | Exact category match |

Both dates are inclusive. When both are present, from must be on or before to. Empty values, repeated values and malformed dates/category identifiers return 400 with error.code INVALID_FILTER. A correctly formatted category with no matching records returns 200 with an empty expenses array. Omitted parameters add no restriction. Unrecognized query parameters retain the previous ignored behavior.

Example GET /api/expenses?from=2026-12-01&to=2026-12-05&category_id=CT02 returns the existing { "expenses": [...] } envelope, with expense_date and amount represented as strings. Ordering remains expense_date descending, then expense_id, with a 500-row maximum applied after filtering. Pagination and a UI filter remain future work.

Responses are 200 for successful reads including empty results, 400 for invalid filters, 401 for missing/invalid sessions, 403 for denied employee access, 429 for rate limiting and 503 for authentication/database availability failures. Filter values use PostgreSQL bound parameters. Reads use the existing explicit read-only transaction.

### Verification and private authentication

The normal backend command is npm.cmd start --prefix backend. The frontend command is npm.cmd run dev --prefix frontend. Run both from the repository root in separate terminals. Vite proxies /api to port 3000.

Phase 1 checks confirmed backend, frontend and proxy HTTP 200; missing and intentionally invalid sessions returned 401. A read-only catalog/data check confirmed EMP-0001 is Active, Farm Manager and has one auth link. A valid private session was unavailable to the verification process, so real-account GET /api/users/me remains pending.

To complete the check, open the Vite address, enter your existing Supabase credentials privately, and sign in. Use Copy token for Postman. In Postman select EggTrack Final Local, set baseUrl to http://127.0.0.1:3000 and paste the token into the local secret accessToken value. Send GET {{baseUrl}}/api/users/me using Bearer {{accessToken}}. Confirm 200 and employee.employee_id EMP-0001, employee.status Active, employee.position Farm Manager. Keep the token and private sign-in response off camera. The separate sign-in helper is also documented in EggTrack_Postman_SignIn.md.

The appended Phase 1 expense filters Postman folder contains only GET requests. Run that folder on its own for this milestone; the original final demonstration includes persistent write requests.

## Phase 2A ? customer management backend

All customer operations require a Supabase session and an active linked employee. Existing website sign-in is team-confirmed. A separate real-session /api/users/me check remains pending and is independent of these isolated tests.

| Method | Route | Permission | Success |
|---|---|---|---|
| GET | /api/customers | Farm Manager, Sales Staff, Accountant | 200 with customers array containing customer_id and customer_name |
| GET | /api/customers?search=Juan | Same roles | 200, including empty array |
| GET | /api/customers/:id | Farm Manager, Sales Staff | 200 with customer object including contact_no |
| POST | /api/customers | Farm Manager, Sales Staff | 201 with customer object and Location header |
| PATCH | /api/customers/:id | Farm Manager, Sales Staff | 200 with updated customer object |

Accountants retain list/search access to identifiers and names. Other employee roles are denied customer access. Contact details are available only through detail and write responses for managers and sales staff.

Search is an optional, trimmed, case-insensitive substring match on customer ID or name. Supply one nonblank string of at most 50 Unicode characters. Control characters and repeated search parameters are rejected. Percent, underscore and apostrophe are literal search characters. List order remains customer_id ascending with a limit of 500. Omitted search returns the original list shape. The Phase 2A parameter name is search. Pagination is future work.

POST accepts customer_name (required) and contact_no (optional). Names are trimmed, contain 1?50 Unicode characters, and allow ordinary punctuation and international names. Control characters are rejected. Contact must be null or a string of exactly 11 digits beginning with 09. Omission on creation stores null. Empty strings and numeric contacts are invalid.

PATCH accepts one or both fields. An omitted field is preserved, and explicit contact_no: null clears the contact. Empty objects and unknown fields, including customer_id, role and employee_id, are rejected. The identifier in the URL must match CUS- followed by four digits. Names and contact numbers are not unique in the existing schema; duplicate names/contact values can identify different customers.

Example POST /api/customers body:
```json
{"customer_name":"Example Customer","contact_no":null}
```

Illustrative response (the server assigns the available ID):
```json
{"customer":{"customer_id":"CUS-0000","customer_name":"Example Customer","contact_no":null}}
```

Example PATCH /api/customers/CUS-0000 body:
```json
{"customer_name":"Corrected Customer"}
```

Customer creation uses the existing transaction utility, a transaction-level advisory lock, and selection of a free ID from the schema's CUS-0000 through CUS-9999 range. ON CONFLICT DO NOTHING and bounded retry protect against conflicting external inserts. Allocation exhausts safely with 409 CUSTOMER_ID_UNAVAILABLE. An update changes only supplied allowlisted fields, preserving the business ID and sale references. Concurrent updates to the same field use last-writer-wins semantics.

Errors include 400 INVALID_REQUEST for customer validation, 400 INVALID_JSON for malformed JSON, 401 UNAUTHORIZED, 403 FORBIDDEN or EMPLOYEE_ACCESS_DENIED, 404 NOT_FOUND for missing records, 409 CUSTOMER_ID_UNAVAILABLE or WRITE_CONFLICT, 413 oversized payload, 415 unsupported request media type, 429 rate limiting and sanitized 503 SERVICE_UNAVAILABLE. Responses use the existing error object. A missing search match is 200 with {"customers":[]}.

### Verification and repeatability

Phase 2A executed 27 backend tests, 15 frontend tests and a successful frontend production build. The separate customer integration suite passed 13 reported tests including its parent test. It exercised HTTP requests against disposable in-memory PostgreSQL through the existing PGlite QA engine, using test-only authentication identities. It covered creation, correction, literal search, missing records, role permissions, ID collision/retry, ID exhaustion, eight concurrent HTTP creates, safe database errors, retained sales references and stock balances. Production creation, sale pricing, oversell rollback, cancellation and expense CRUD/filter regression scenarios also passed.

Run from the repository root:
```powershell
npm.cmd test --prefix backend
npm.cmd run verify:customers --prefix backend
npm.cmd test --prefix frontend
npm.cmd run build --prefix frontend
```

The integration script reuses .tmp/pg-qa/node_modules/@electric-sql/pglite already installed on this machine. Another test installation can be selected with EGGTRACK_PGLITE_MODULE pointing to its absolute module directory. A fresh checkout needs that QA engine available to run verify:customers. The ordinary backend test command has no PGlite dependency. The integration suite loads the reviewed schema only into its disposable database and never reads .env.

Concurrent requests were tested against a single embedded PostgreSQL engine. Separate-session advisory-lock contention on a live server remains unverified. Phase 2A performed no live customer writes. The tests prove isolated application behavior, while the user reports the working real-account website login.

### Phase 2B frontend integration

Implemented in frontend/src/customers.js and mounted by main.js through the existing authenticated API wrapper. Customers navigation is available to Farm Manager, Sales Staff and Accountant. The page provides explicit server search, clear search, loading/empty/error/retry states, assigned-ID confirmation and refresh. Farm Managers and Sales Staff can open contact details, create customers and save corrections. Accountants receive only IDs and names. A correction sends only changed fields; clearing a saved contact sends null. Duplicate form submission is blocked while its request is pending, and stale search/detail responses are ignored.

The Sales form now offers Walk-in and Completed online sale types. Its searchable selector displays the name and ID and verifies the selected customer through a fresh detail request before saving. Walk-in writes use POST /api/sales with an optional customer_id. Completed online writes use POST /api/orders and require a customer. Both submit trays multiplied by 30 as egg quantities. The selected customer is cleared after success. A missing customer blocks the sale and prompts a fresh selection. An Add or correct a customer link opens the Customers page; return to Sales and search for the saved customer to select it. Navigating between pages starts a fresh sale form.

Phase 2B verification passed 27 backend tests, 13 customer integration tests (including the parent test), 18 frontend tests and the production build. The production bundle was exercised in headless Edge through the actual Express app and disposable PGlite PostgreSQL, with fixture Supabase sign-in. Browser checks passed creation, partial correction, ID/name search, empty results, validation messages, duplicate submit prevention, read retry, stale searches, role-specific controls, expired sessions and explicit logout. The integrated forms recorded 95 Small eggs, sold two walk-in trays to a newly created customer for PHP 360.00, rejected a missing/stale online customer and then saved one completed online tray sale to an existing customer. An additional 30-egg production entry followed by a walk-in sale without a customer also passed, and the dashboard showed PHP 720.00 revenue. Dashboard, inventory, expense creation/correction/reload also passed.

Customers and Sales fitted viewports 1366x768, 768x1024 and 390x844 without document overflow. Screenshots were inspected for desktop customer management and mobile Sales. Tests used synthetic data only. Real-account customer creation/correction and sales writes were not part of this verification. The user previously confirmed real website sign-in.

Repeat the browser integration after a frontend build with node backend/integration/customer-ui.js from the repository root. It uses the existing .tmp/browser-qa Playwright installation, .tmp/pg-qa PGlite installation and installed Microsoft Edge. The fixture authentication is confined to this disposable test server. Screenshots are written to the Windows temporary directory. No new runtime dependency is required.

Customer deletion, customer accounts, pending orders, audit history and conflict-resolution UI remain future work. Rollback of Phase 2A consists of reverting these customer-route additions and restoring the prior list handler. Preserve any customer records created after release for review.

## Proposed MongoDB report — pending implementation

GET /api/reports/coursework/expenses-by-category will read the existing local eggtrack_db sample dataset directly. Supabase session verification and active employee linkage precede report access, limited to Farm Manager and Accountant. PostgreSQL remains authoritative for operational data.

Inspect actual collection spelling and BSON field types first. The paper shows expenses with Expense_Date, Category_Name and Amount. Use a dedicated database account with read permission on the sample database. An aggregation with match/group/sort will return counts and totals by category, using decimal-safe arithmetic. Return explicit metadata such as dataset: ITCC33_SAMPLE, source: eggtrack_db and sampleData: true. Optional date bounds must use a documented timezone and inclusive end-date semantics.

Proposed files are backend/src/coursework-database.js, backend/src/coursework-routes.js and backend/test/coursework-reports.test.js, plus an optional route mount in final-api.js. Introduce the driver/configuration only when that milestone is approved. MongoDB initialization must be optional, lazy and time-bounded so an unavailable MongoDB service affects only this report. Return 503 REPORT_UNAVAILABLE for unavailable sample data. Test known sample totals, empty results, permissions, BSON types and MongoDB outage isolation. Rollback is disabling the optional report and reverting its code. The two databases have independent datasets and no synchronization.

This contract adapts the November 2026 API Design Document to the installed PostgreSQL schema, following the user's explicit instruction on 2 December 2026 to preserve that schema. The original PDF describes individual eggs and customer accounts; those concepts are not silently mapped to size reference rows or employee identities.

The API uses `/api` as its base path. Supabase Authentication verifies the session; the linked active employee determines permissions. Business data is persistent in existing public tables. PostgreSQL connections verify TLS. No database schema or access policy changes are required for this implementation.

## Resource meanings

| Resource | Installed representation | Behavior |
|---|---|---|
| Eggs | `production` and `production_detail` | A batch of quantities by egg size, not individually identified eggs |
| Users | `employee`, linked through `employee_auth_link` | Employee profiles; credentials remain in Supabase Auth |
| Orders | `sale` with `sale_type = Online` and `sale_detail` | Completed online sales only; no pending orders, reservations or payment-status lifecycle |
| Sales | `sale` and `sale_detail` | Egg quantities and database prices, with atomic stock deduction |
| Trays | Calculated from latest `inventory` row per size | `floor(available_stock / 30)` full-tray equivalents and remainder; no packing-history mutation |
| Expenses | `expense` and `expense_category` | Persistent costs, description corrections and full editable-field replacements |

Thirty eggs equal one tray. All database stock and sale quantities are eggs. A tray sale in the frontend sends `trays * 30`; the server computes its price from `egg_size.unit_price`. Client-supplied totals or prices are rejected. The database's Extra Large value is displayed as the frontend's Extra-Large label through the stable SZ04 identifier.

## Implemented routes

| Methods | Path | Purpose and permissions |
|---|---|---|
| GET | `/health` | Public liveness; `mode: persistent` distinguishes final server |
| GET | `/users/me` | Current verified active employee, all recognized staff roles |
| GET, POST | `/users`, `/employees` | Staff list and employee-profile creation, Farm Manager |
| GET, PATCH | `/users/:id`, `/employees/:id` | Staff details and partial profile/status/position correction, Farm Manager; cannot revoke own manager access |
| GET | `/egg-sizes` | Size reference data, all active staff |
| GET, POST | `/eggs` | List production batches; create as Farm Worker or Farm Manager |
| GET, PUT, DELETE | `/eggs/:id` | Retrieve batch; Farm Manager can replace or remove today's batch if stock remains valid |
| GET | `/production` | Flat production history, all active staff |
| GET | `/inventory`, `/trays` | Latest stock snapshots and derived tray equivalents, all active staff |
| GET, POST | `/sales` | Read as Sales Staff, Accountant or Farm Manager; create as Sales Staff or Farm Manager |
| GET, DELETE | `/sales/:id` | Read authorized sale; Farm Manager can cancel today's sale and restore stock |
| GET, POST | `/orders` | List/create completed online sales; same permissions as sales; creation requires an existing customer ID |
| GET, POST | `/customers` | List/search as Manager, Sales Staff or Accountant; create as Manager or Sales Staff |
| GET, PATCH | `/customers/:id` | Details including contact and partial corrections, Manager or Sales Staff |
| GET | `/expense-categories` | Farm Manager or Accountant |
| GET, POST | `/expenses` | List/create expenses, Farm Manager or Accountant |
| GET, PATCH, PUT | `/expenses/:expenseId` | Retrieve, correct description or replace editable fields, Farm Manager or Accountant |
| DELETE | `/expenses/:expenseId` | Delete an expense, Farm Manager |
| GET | `/dashboard` | Database aggregates; revenue and expense fields omitted for roles without access |

These are the implemented operations. Account creation/deletion, linking identities and password administration are not employee CRUD operations. Existing Supabase accounts are used; this application does not create accounts or rewrite auth links. Trays are read-only derived data. Completed online orders use sale IDs; retrieve/cancel them through the sale route. Historical stock corrections and sale replacements are intentionally unsupported rather than inconsistently rewriting inventory history.

## Request examples

Production on the current Manila date:

```json
{"production_date":"2026-12-02","lines":[{"size_id":"SZ01","quantity":60}]}
```

Send with POST `/api/eggs`; success is 201 and the response includes `egg.production_id`. Send the same shape with PUT `/api/eggs/:id` to replace today's batch. The current date is required for stock writes; change the example date when rehearsing on another day.

Sale of one tray of Small eggs:

```json
{"sale_date":"2026-12-02","sale_type":"Walk-in","lines":[{"size_id":"SZ01","quantity":30}]}
```

Send with POST `/api/sales`; success is 201 and the response includes `sale.sale_no`, priced line items and `total_amount`. For POST `/api/orders`, use the same shape with `sale_type: Online` and an existing `customer_id`. This records a completed transaction, not a reservation.

Expense:

```json
{"expense_date":"2026-12-02","category_id":"CT02","expense_desc":"Receipt books for deliveries","amount":"125.50"}
```

POST returns 201 with `expense.expense_id` and a Location header. GET by ID returns 200. PATCH accepts only `expense_desc`; PUT accepts the four editable fields above. The employee ID is assigned from the verified session on creation, never accepted from the caller. A negative amount returns 400 with `error.code = INVALID_EXPENSE`.

## Integrity and security

Stock mutations acquire a PostgreSQL transaction-level advisory lock and lock latest inventory rows. Production, sale details and inventory changes commit or roll back together. A new daily snapshot carries forward the latest stock. Writes must use today's Manila date; future snapshots and insufficient stock produce errors. Corrections cannot make stock, produced counts or sold counts negative. Other programs writing these tables must follow the same stock protocol; direct out-of-band SQL can violate application-level consistency.

The configured database connection is privileged. RLS remains enabled, with existing policies unchanged, but SQL executed through this connection is authorized by Express, not by the browser user's RLS identity. A dedicated restricted server role would require a separately reviewed privilege migration. Never expose the database URL or privileged keys to the frontend.

Supabase tokens are verified with `getUser` for each request. Role, status and employee linkage come from PostgreSQL. Requests have bounded JSON bodies, field allowlists, server-generated IDs and parameterized SQL. Unrecognized roles and ambiguous/missing employee links are denied. The API does not trust a client-supplied employee ID, price, total or role.

Local HTTP uses loopback only; Supabase and PostgreSQL use verified TLS. Node startup uses the Windows system CA store without disabling certificate validation. The rate limiter is per-process and intended for this local deployment. Internet deployment requires HTTPS termination, appropriate network restrictions and a shared rate-limit store when scaled.

## Responses and limitations

200 indicates a successful read/update; 201 creation; 204 deletion; 400 invalid input; 401 invalid/missing session; 403 denied employee role; 404 missing route/record; 409 stock conflict; 413 oversized JSON; 415 wrong content type; 429 rate limit; 503 database or authentication-service failure. Error responses use `{ "error": { "code": "...", "message": "..." } }`.

The API demonstrates Richardson Level 2 through resource URLs, HTTP methods and meaningful statuses. It does not implement HATEOAS. Lists have fixed upper limits (500 records, or 1,000 flat production lines); paginated browsing is future work. Dashboard aggregates cover all records. There is no audit-history table, idempotency-key store, automatic offline synchronization, persistent packing history or pending-order workflow. The frontend disables submit buttons during writes; do not automatically retry a timed-out POST without checking whether it committed.

## Validation evidence

Unit tests use explicitly labeled test fixtures and do not prove live authentication or persistence. Live catalog reads verified the schema, RLS flags and linked active manager. A rollback-only integration check against real PostgreSQL exercised production, sale pricing, insufficient-stock rejection, cancellation and stock restoration; its Auth identity was a test fixture and all database changes were rolled back. Verify the real-account sequence privately with the Postman sign-in helper. A live persistence rehearsal requires approval to create and correct one expense.
