# EggTrack Phase 3E — employee invitations

Completed locally on December 11, 2026 (Asia/Manila). The complete UI workflow is verified with actual Express, disposable PGlite PostgreSQL and a fake Supabase provider. **Live invitation delivery and live account setup are not verified or enabled.**

## A. Exact files changed in Phase 3E

Existing files updated:

- frontend/src/api.js — tab-scoped SDK storage, explicit callback handling and closed-invitation message.
- frontend/src/employees.js — invitation section for the selected employee; lifecycle cleanup and refresh after profile changes.
- frontend/src/main.js — dedicated setup startup before the ordinary employee-link gate; verified identity handoff.
- frontend/src/style.css — small invitation section spacing and wrapping rules.
- backend/src/employee-invitations.js — manager latest-status/action lookup, recipient preflight, reused acceptance checks and journal-ID provider context.
- backend/src/invitation-routes.js — capabilities, latest-status and recipient-preflight reads.
- backend/src/invitation-admin.js — fixed HTTPS callback carries the nonsecret journal UUID.
- backend/test/invitation-admin.test.js — callback context and invalid identifier tests.
- backend/integration/invitation-http.js — new read-contract authorization and no-write recipient checks.
- docs/EggTrack_Final_API_Design.md — current Phase 3E contracts.

New files:

- frontend/src/invitations.js — selected-employee manager controls and recovery of interrupted requests.
- frontend/src/invitation-callback.js — callback validation and early URL scrubbing.
- frontend/src/invitation-setup.js — recipient verification, private sign-in and password setup.
- frontend/test/invitation.test.js — six focused frontend tests.
- backend/integration/invitation-ui.js — built frontend/browser → Express → disposable PostgreSQL workflow.
- docs/EggTrack_Phase3E_Invitations.md — this implementation and staging record.

Other preexisting modified/untracked files remain in the checkout. Phase 3E did not modify server.js, private environment files, package dependencies or the migration proposal. No commit, push, Git reset, production write or real invitation occurred.

## B. Manager interface

Open Employees, select View / edit, then use Login invitation. The UI checks the authenticated manager-only capabilities endpoint before showing actions. Latest status and permitted actions come from the service; the browser does not derive account-link status from employee fields.

Email input follows backend validation: trimmed ASCII email, at most 254 characters. Creation sends only email and a UUID Idempotency-Key. The email/key pair is persisted in sessionStorage before sending. Duplicate submit is guarded. After a lost response, the form keeps its original email/key, including across reload; Check same request again replays that exact request. No automatic retries or polling occur.

Displayed journal states: Pending (sending), Awaiting acceptance (sent), Requires reconciliation, Failed, Accepted, Revoked and Expired. Refresh reads current state. Revoke requires confirmation. Retry appears only for a backend-authorized proven pre-delivery failure. Unknown delivery outcomes offer reconciliation without an unrestricted resend. Three delivery attempts per employee/email in 24 hours remain the existing service limit.

## C. Acceptance and password setup

1. The administrator adapter uses a fixed HTTPS /invite/accept callback and adds invitation_id from the journal, not an employee ID or email supplied by the recipient.
2. The browser captures and removes callback secrets/errors from the address before constructing the Supabase client. A type=invite fragment is passed to auth.setSession. Malformed/ambiguous callbacks fail closed.
3. GET /api/employee-invitations/:id/acceptance verifies the provider UUID, confirmed matching email, unexpired open request, active recognized employee and absence of conflicting links. It creates no account link.
4. An eligible invited user sets and confirms a password of at least eight characters; configured Supabase rules also apply. The browser repeats preflight before auth.updateUser({password}). Express never receives passwords.
5. POST /api/employee-invitations/:id/accept inserts the account link and accepts the journal atomically. GET /api/users/me refreshes the database role before Open EggTrack becomes available.
6. Existing-account recipients can sign in privately on the setup screen and accept without resetting their password. This does not provision or discover an existing account automatically: the invitation must already have its exact provider UUID recorded by the trusted adapter.

Supabase owns session serialization in sessionStorage. No new password, access/refresh token or invitation secret is saved to localStorage. Existing localStorage sessions are not migrated, so existing users may need to sign in again. Same-tab reload restoration works; closing the tab ends that stored session. The URL contains only a nonsecret journal UUID after scrubbing.

An SDK code-exchange branch exists for callbacks with an original PKCE verifier. Browser verification exercised the invitation fragment/session flow and private existing-account sign-in, not real provider code exchange or real email-link delivery. It must not be presented as proof that a fresh invitation supports cross-browser PKCE.

## D. Disabled behavior

The existing .env.example remains EGGTRACK_INVITATIONS_ENABLED=false. Capabilities returns enabled:false only to an active linked manager, without querying the unapplied journal. The UI then displays: Employee invitations are disabled. Employee records can still be created and corrected. No Invite, retry or revoke control appears. Recipient lifecycle routes return 404 while disabled.

The current normal server intentionally has no live admin adapter. Changing only the environment flag to true causes a safe configuration failure; it does not activate email sending. Do not turn it on in the current live checkout.

## E. Authorization and security

- Supabase verifies sessions; PostgreSQL employee records determine privileges. Only an Active Farm Manager administers invitations. Every mutation rechecks authorization under the existing employee-administration transaction lock.
- Recipient preflight/acceptance are narrowly scoped session-only exceptions before the employee-link gate. They never authorize ordinary farm operations for unlinked users.
- Inactive, wrong, unverified/mismatched, expired, revoked or previously accepted recipients are rejected. Unique account-link constraints and transactional acceptance prevent duplicate/conflicting mappings.
- No caller-selected position, status, Auth UUID, employee mapping, password or callback is accepted by the acceptance API.
- Server-only administration remains injectable. No service-role key or secret client is bundled into the frontend. Provider errors are sanitized; uncertain outcomes require reconciliation.
- RLS/browser-role restrictions in the existing proposal are unchanged. No policy or schema was applied to Supabase. The current privileged PostgreSQL connection still makes Express authorization essential.
- UI hints can become stale; the backend rechecks every action. The process-local HTTP limiter and persisted invitation delivery budget remain in force.

## F. Actual automated results

| Command | Result |
|---|---|
| npm.cmd test --prefix backend | 36 passed; 0 failed |
| npm.cmd run verify:invitation-http --prefix backend | 12 passed; 0 failed |
| npm.cmd run verify:invitations --prefix backend | 13 passed; 0 failed |
| npm.cmd run verify:employees --prefix backend | 10 passed; 0 failed |
| npm.cmd run verify:customers --prefix backend | 13 passed; 0 failed |
| npm.cmd test --prefix frontend | 28 passed; 0 failed |
| npm.cmd run build --prefix frontend | Passed |

Node's integration counts include the parent test. Frontend totals include ten historical browser-storage prototype logic tests; active account authorization is covered separately by current API and browser tests. No database-verification command that reads private live configuration was run.

## G. Actual browser results

| Script | Result |
|---|---|
| node backend/integration/invitation-ui.js | Passed |
| node backend/integration/employee-ui.js | Passed |
| node backend/integration/customer-ui.js | Passed |

The new script checks manager controls, invalid email, double submit, an actual committed request with an intentionally lost HTTP response, same-UUID recovery after reload, status display, cancelled/confirmed revocation, safe retry/reconciliation, recipient identity rejection before password setup, password validation/provider failure, successful setup/linking, repeated acceptance rejection, existing-account acceptance, role restrictions, inactive access denial, logout and fresh sign-in with the newly set fake-provider password. Disabled UI preserves employee creation. No browser runtime errors remained.

Manager invitation and recipient completion screens were checked at 1366, 768 and 390 pixels; no page overflow was detected. The 390-pixel password form and manager/completion screenshots were also inspected visually. Existing employee/customer scripts cover their profile workflows and farm production, sales, inventory, dashboard and expense regressions. The existing generic Expenses navigation link is preserved for restricted roles and displays its permission-denied screen; the API still returns 403.

## H. Fake provider boundary

The browser uses the installed Supabase JavaScript SDK with intercepted Auth HTTP responses. The administrative provider is injected and never constructs a live admin client. Password changes are recorded only in disposable fixture memory and the fake sign-in endpoint checks the updated password. Backend Auth verification accepts only fixture tokens; all application reads/writes go to a newly created PGlite database.

Unknown external browser requests are aborted. Password/token fields are asserted absent from application POST bodies. Tests check empty localStorage, no password in sessionStorage, scrubbed callback URLs, exactly one accepted account link and no manager privileges for a Farm Worker. Real mailbox delivery, SMTP, provider expiration/consumption and production account-link behavior remain unverified.

## I. Remaining live requirements and limits

- Separately approve the existing employee_invitation migration proposal, narrow backend grants, existing employee_auth_link uniqueness/foreign keys, retention and the three-per-day delivery budget.
- Review and implement a server-only live admin-client bootstrap. It must use the staging Supabase project, no session persistence/refresh and no frontend secret exposure. That bootstrap is deliberately not implemented in this milestone.
- Configure and verify the exact HTTPS callback, SPA fallback, email template preservation of redirect parameters, email expiration, SMTP/sender and controlled test recipient.
- Supabase Auth password updates and PostgreSQL linking cannot share one transaction. If a password update succeeds and acceptance later fails, the user may have an Auth password but no farm access. Resolve the durable journal/link state; do not blindly resend or delete users. An acknowledged password update is not repeated within the current setup view. Reload/return to sign-in permits recovery; already-accepted links reject another acceptance.
- Existing-account provider conflicts and unknown outcomes may need private operator reconciliation. The UI intentionally cannot search accounts by email or repair links.
- Disposable PGlite tests do not prove separate networked PostgreSQL session-lock behavior. Review/test that and operational recovery before production.
- SessionStorage is accessible to scripts running on the same origin. It is not an HttpOnly-cookie architecture. Avoid untrusted scripts; this phase adds no new third-party frontend scripts.
- Interrupted request recovery survives same-tab reload, not tab closure. Closing the tab loses its pending metadata; inspect the backend latest status before attempting a new request. No unrestricted resend shortcut is provided.

## J. Safe staging sequence (instructions only; not executed)

1. Obtain approval for a **separate staging Supabase project** and controlled test mailbox. Keep production and staging feature flags false. Use synthetic employee records and a staging manager; never copy private production credentials into frontend variables.
2. Review the proposal at supabase/proposals/employee_invitations.sql and its employee/auth-link dependencies. After explicit schema approval, apply it **only to staging**. Verify its unique open-request/idempotency constraints, account-link uniqueness, RLS and lack of browser-role grants/policies. Confirm the chosen backend role has only the required journal/link/employee access.
3. In a separately reviewed backend change, construct a Supabase admin client from server-only staging settings with persistSession:false, autoRefreshToken:false and detectSessionInUrl:false. Pass its auth.admin object to createInvitationAdminAdapter with a fixed HTTPS callback, for example https://staging.example.invalid/invite/accept. Inject that adapter through createFinalApp(db,auth,{invitations:{enabled:true,admin:adapter}}) only in the explicitly enabled staging configuration. Never take the callback from an HTTP request.
4. Deploy staging behind HTTPS with same-origin /api routing and an index.html fallback for /invite/accept. In staging Supabase → Authentication → URL Configuration, set the staging site URL and allow the fixed callback origin/path with its invitation_id query. Test the exact generated URL in the allow-list configuration; do not use a broad wildcard host or redirect path. Confirm the invite email template preserves that URL. Match the provider invitation lifetime to the application's one-hour journal lifetime or document the shorter effective expiry.
5. Configure the staging sender/SMTP and password rules. Enable only controlled staging delivery. Do not assume an SDK success proves inbox arrival. Disable invitation URLs/authorization headers/passwords in request, analytics and error logs; keep the callback free of third-party scripts.
6. Before enabling staging, run every command in section F plus all three browser commands in G. The existing local QA modules are required; this milestone did not install dependencies. Confirm disabled behavior first. After the reviewed bootstrap exists, set only staging EGGTRACK_INVITATIONS_ENABLED=true and restart the staging backend.
7. Privately sign in as the staging Farm Manager. GET /api/users/me must show the expected active manager; GET /api/employee-invitations/capabilities must return enabled:true. Select a synthetic active nonmanager employee and request one controlled invitation through Employees. Check the returned status/journal and the actual received mailbox link.
8. Open the real staging invitation in a clean browser, set a password privately, complete acceptance and verify GET /api/users/me shows the intended active employee and database role. Verify logout/fresh sign-in, denied manager operations, expiration, revocation and inactive-account denial using only synthetic records. Explicitly inspect unknown-provider and lost-response recovery before any retry.
9. Roll back activation by setting staging EGGTRACK_INVITATIONS_ENABLED=false and restarting. The UI becomes informational while normal employee management remains available. Preserve the journal and existing links for reconciliation; do not drop objects or automatically delete Auth users. Reverting frontend storage may require fresh sign-in and should not import old sessions blindly.

Official references: [invitation administration](https://supabase.com/docs/reference/javascript/auth-admin-inviteuserbyemail), [redirect configuration](https://supabase.com/docs/guides/auth/redirect-urls), [authenticated password updates](https://supabase.com/docs/reference/javascript/auth-updateuser). These describe provider behavior, not evidence of a successful live EggTrack invitation.

## K. Next milestone

Review the staging-only migration/permissions and server admin bootstrap, then perform one explicitly approved real staging invitation with a controlled mailbox and record its acceptance, authorization and rollback evidence. Do not start customer authentication, MongoDB integration or production activation as part of Phase 3E.
