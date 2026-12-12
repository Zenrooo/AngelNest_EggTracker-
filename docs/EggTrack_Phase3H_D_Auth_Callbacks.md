# Phase 3H-D — authentication callbacks

## A. Flow found

The installed Supabase JavaScript client used its default implicit flow. It is now explicitly configured with `flowType:'implicit'`, `detectSessionInUrl:false`, and tab-scoped sessionStorage. Signup/invitation callback modules capture provider fragments, scrub the URL before SDK initialization and explicitly call `auth.setSession`. Both also contain a code-exchange branch which requires an SDK PKCE verifier; PKCE is not the configured flow and that branch is not verified as cross-device invitation support. The backend verifies the access token through Supabase and obtains employee permissions from PostgreSQL.

## B. Files modified

Added `frontend/src/callback-config.js` and `frontend/test/callback-config.test.js`. Modified `frontend/src/api.js`, `frontend/src/registrations.js`, `frontend/vite.config.js`, `backend/src/invitation-admin.js` and `backend/test/invitation-admin.test.js`. Added this report. Existing uncommitted work is preserved.

## C–D. Callback configuration

For local development the signup callback is `http://127.0.0.1:5173/register/confirm` and invitation callback is `http://127.0.0.1:5173/invite/accept`, when that is the browser's actual origin. `http://localhost:5173` is distinct and must be allowed separately if used. Other local ports require matching entries. Local non-loopback HTTP is rejected by the signup helper.

For a staging build, set public `VITE_APP_ORIGIN=https://eggtrack-staging.example.test` and `VITE_API_BASE_URL=https://eggtrack-api.example.test` to the actual separate staging frontend/backend origins. Both are placeholders; do not use production values. Build with `npm.cmd run build --prefix frontend -- --mode staging`. The build rejects a missing/invalid staging app origin. At runtime the browser's origin must exactly match VITE_APP_ORIGIN before the Supabase client is created. HTTPS is mandatory, and credentials, query strings, paths and localhost are rejected in staging. Signup always appends `/register/confirm` to the approved origin; no user-provided redirect destination is accepted.

The server invitation adapter uses a separately configured, trusted fixed frontend callback such as `https://eggtrack-staging.example.test/invite/accept`, and appends a nonsecret journal UUID as `invitation_id`. It rejects query strings, fragments and credentials in the configured base. HTTP localhost is allowed only when the server explicitly supplies `allowLocal:true` and only for localhost/loopback. This adapter is not wired to live invitation startup and the flag stays off. Do not use `allowLocal` in staging. Confirm the server's configured frontend origin matches the staging build independently; no current startup check binds the adapter callback to VITE_APP_ORIGIN.

## E–G. Signup, invitation and safeguards

Signup uses `auth.signUp` with email confirmation redirect; after callback `setSession` or same-tab session restoration, the authenticated user must request access. Express verifies confirmed email. Pending users receive no farm access; a manager must approve an active nonmanager employee link before `/api/users/me` grants the employee's database role. Invalid, expired, missing-session and provider failure responses show generic messages without provider token/error text. A repeated empty callback may restore an existing same-tab session and still undergo backend eligibility checks; a new tab without session shows an invalid/expired message. No URL-provided role, employee ID or external redirect is trusted.

Invitations use a distinct `/invite/accept` callback and backend preflight. A verified matching Auth UUID/email and eligible active employee are checked before password setup or linking; closed, repeated or conflicting invitations fail. Password updates go directly to Supabase. Disabled invitations return safe unavailable results. No admin key is placed in the frontend. Invitation and registration access/link conflicts remain backend-enforced.

## H. Manual Supabase Dashboard configuration — later, on a separate staging project

1. Open **Authentication → URL Configuration**. Set the staging **Site URL** to the exact staging frontend origin, e.g. `https://eggtrack-staging.example.test`. Do not use the production project or production URL.
2. In **Redirect URLs**, add the exact signup callback `https://eggtrack-staging.example.test/register/confirm` and the invitation destination `/invite/accept` for that same origin. Invitation URLs also include a varying `invitation_id` query string. Test the provider's allowlist matching for that parameter on staging; use only the narrowest supported match and do not add a wildcard domain. Review the [Supabase redirect URL documentation](https://supabase.com/docs/guides/auth/redirect-urls).
3. For local testing add `http://127.0.0.1:5173/register/confirm` and the corresponding `/invite/accept`; add localhost variants only if actually used. Match the actual Vite port.
4. Under Auth email/provider settings enable email confirmation. Review the **Confirm signup** and **Invite user** email templates and ensure their confirmation links preserve the configured redirect. Configure the hosting SPA fallback for both callback paths before testing. Never place tokens in logs or analytics.
5. Supabase's built-in sender is for limited testing and currently sends only to organization team addresses, with two emails per hour per project. Check current [Supabase email limits](https://supabase.com/docs/guides/auth/auth-smtp). No purchased domain or custom SMTP is required for this local milestone.

These are future manual settings. No dashboard settings or real emails were changed during this work.

## I. Actual local tests

- Backend tests: 45 passed. Frontend tests: 35 passed. Production build passed.
- Registration integration: 16 passed. Invitation HTTP: 12; invitation service: 13; employee: 10; customer: 13 passed. Counts include parent tests where applicable.
- Signup, invitation, employee and customer browser regression scripts passed with fake Supabase HTTP responses, disposable PostgreSQL and the installed SDK. Signup fixture tests verify confirmation, pending denial, manager approval and login; invitation tests verify wrong/unconfirmed recipient, expiry/revocation, repeat acceptance, password setup and role denial.
- Local/staging callback origin construction, invalid origins, rejected external-origin mismatch, URL fragment scrubbing and both callback types passed unit tests. Staging Vite build with placeholder HTTPS origins passed; normal local build was restored.
- Initial concurrent browser runs were disrupted by rebuilding their shared dist directory; reruns against a stable build passed.

The browser exercises the configured implicit SDK `setSession` path with fake Auth HTTP. It does not prove real Supabase email delivery, token expiration semantics, invitation query allowlisting, PKCE verifier behavior, cross-device flows or a live staging callback. No live secrets/users/data were accessed.

## J–K. Remaining work

Staging startup remains fail-closed. A separate staging project, approved schema/links/grants, hosted frontend/backend, trusted server admin bootstrap, email settings, shared abuse controls, real provider callback verification and test mailbox remain future steps. The next milestone is the full isolated staging bootstrap; it must preserve the existing guards and distinguish fixture success from live delivery.
