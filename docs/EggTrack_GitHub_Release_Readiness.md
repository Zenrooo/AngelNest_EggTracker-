# EggTrack GitHub development release readiness

Reviewed 12 December 2026. This is a development release preparation, not a production sign-off.

## Current Git state and teammate contributions

`main`, `origin/main`, and `origin/customer_ui` all pointed to `15186cb` after a successful `git fetch origin --prune`. There were no incoming commits or branch differences at fetch time. Twenty-one tracked files are modified and none were staged; the remaining development files are untracked. Remote state can change, so fetch and compare again before sharing. The earlier teammate login/UI commit `d58c1b0` by Giancarlo Paredes and its merge are in the shared history. Do not overwrite it: create a feature branch from the current checkout, retain the full history, and review any new teammate commits on a pull request. Likely future conflicts are `frontend/src/main.js`, `frontend/src/api.js`, `frontend/src/style.css`, `backend/src/final-api.js`, and shared configuration or schema proposal files. No current conflict was found. Untracked file authorship cannot be established from Git.

## Scope of local changes

- Phase 3F: employee self-signup/review modules, registration routes, rate controls, schema proposals and tests. Feature activation remains gated; real email, callbacks, approval, and migrations have not been verified or enabled.
- Phase 3H: staging configuration, hosted routing/CORS, callback configuration, tests and documentation. Hosting support is implemented locally, while staging bootstrap and real callback configuration remain blocked/unverified. The older Phase3H Completion note describes its historical point in time; Phase3H_C and Phase3H_D document later work.
- Phase 4A: optional MongoDB API/UI, driver/lockfile and tests. It is a distinct coursework database, not a PostgreSQL replica. Prior phase notes record real read-only collection inspection and disposable MongoDB testing; this release run did not repeat live MongoDB tests. The module includes limited CRUD for interface-created records, so do not describe the complete module as read-only. Production transaction ownership remains PostgreSQL.
- Customer portal: verified session and `customer_auth_link`-bound profile and purchase reads, password update through Supabase, user interface and disposable database/browser tests. Real customer login/linking was not verified; customer self-signup and automatic linking do not exist. Staff denial messaging was corrected. Existing customer/employee management and farm workflows remain in the shared code.
- SQL proposal files are review materials, not permission to execute them. `supabase/Supabase.sql` is the historical original and includes destructive statements; do not run it on a live database. The reviewed setup and verification scripts are also not automatically executed by this release.

## Security review and exclusions

The current tracked and unignored untracked worktree files (157 files before the ignore change) were scanned locally for private-key markers, Supabase secret keys, common GitHub/AWS tokens, JWT-shaped tokens, credential-bearing database URIs and matches to confidential local environment values, without displaying values. Three database-URI pattern hits were in backend test fixtures (`backend/test/database.test.js`, `backend/test/staging-config.test.js`, `backend/test/staging-simulation.test.js`); review those fixture URIs before release. No local confidential environment value matched a scanned file. This targeted scan is not proof that every possible secret or historical commit is clean. Run an independent secret scanner and review the staged diff before committing. Do not paste credentials into issues or GitHub.

`.env` and `frontend/.env.local` were already ignored. This review adds ignore rules for machine-local CA/certificate folders, private key and certificate extensions, Postman workspace state, globals and environments. Existing `.env.example` is explicitly allowed as a template. Git ignore does not untrack files already committed; check `git ls-files` if in doubt. The local Postman collections under `postman/` are deliberately excluded from the proposed staging list pending individual review; reviewed collection JSON documents in `docs/` are candidates. Local environment JSON, Postman environments/globals, `.postman`, certificates and all actual `.env` files are excluded. The ignore rules do not remove those local files.

## Verification

- Fetch succeeded with Git's OpenSSL backend and the existing trusted CA bundle after Windows Schannel failed; no certificate verification was disabled.
- `npm.cmd test --prefix backend`: 45 passed.
- `npm.cmd test --prefix frontend`: 35 passed.
- `npm.cmd run build --prefix frontend`: passed. Initial build attempt was blocked by temporary-file permissions; retry passed after granting write access.
- `git diff --check` and `git diff --cached --check`: passed for tracked and staged changes. Git reported line-ending conversion warnings; the check does not cover untracked files until staged.
- Previous session: real Supabase PostgreSQL connectivity and egg-size read worked. Staff/customer browser, farm role and authorization tests used mock Auth and disposable PostgreSQL. Do not claim a real customer login or real invitation/signup was verified. No real service authentication or farm-record write was performed for this release review.

## Manual review and explicit staging

Review the file list and content with teammates before running these commands. `git switch -c` preserves the current worktree when successful; stop if Git reports a conflict. Do not use `git add .`. The list deliberately omits local certificates, Postman workspaces/environments/globals and local `postman/collections`; review the included historical SQL and documentation carefully. Paths are explicit, not wildcards.

```powershell
Set-Location 'C:\Users\Zenro\CSSC21\AngelNest_EggTracker-'
git status --short --branch
git fetch origin --prune
git log --oneline --left-right main...origin/main
git log --oneline --left-right main...origin/customer_ui
git diff --stat
git switch -c feature/eggtrack-auth-and-customer-portal

$releaseFiles = @(
  '.env.example'
  '.gitignore'
  'README.md'
  'backend/integration/customer-portal-ui.js'
  'backend/integration/customer-portal.js'
  'backend/integration/employee-auth-link-schema.js'
  'backend/integration/employee-ui.js'
  'backend/integration/employees.js'
  'backend/integration/invitation-http.js'
  'backend/integration/invitation-ui.js'
  'backend/integration/invitations.js'
  'backend/integration/nosql-ui.js'
  'backend/integration/nosql.js'
  'backend/integration/registration-rate.js'
  'backend/integration/registration-ui.js'
  'backend/integration/registrations.js'
  'backend/package-lock.json'
  'backend/package.json'
  'backend/scripts/inspect-auth-readonly.js'
  'backend/src/customer-portal.js'
  'backend/src/employee-invitations.js'
  'backend/src/employee-registrations.js'
  'backend/src/env.js'
  'backend/src/final-api.js'
  'backend/src/host-routing.js'
  'backend/src/invitation-admin.js'
  'backend/src/invitation-routes.js'
  'backend/src/nosql.js'
  'backend/src/registration-admin.js'
  'backend/src/registration-bootstrap.js'
  'backend/src/registration-rate-store.js'
  'backend/src/registration-routes.js'
  'backend/src/server.js'
  'backend/src/session.js'
  'backend/src/staging-config.js'
  'backend/test/host-routing.test.js'
  'backend/test/invitation-admin.test.js'
  'backend/test/invitation-routes.test.js'
  'backend/test/registration-bootstrap.test.js'
  'backend/test/registration.test.js'
  'backend/test/staging-config.test.js'
  'backend/test/staging-simulation.test.js'
  'docs/EggTrack-API-Postman-guide.md'
  'docs/EggTrack-final-implementation.md'
  'docs/EggTrack_API_Collection.postman_collection.json'
  'docs/EggTrack_Final_API.postman_collection.json'
  'docs/EggTrack_Final_API_Design.md'
  'docs/EggTrack_GitHub_Release_Readiness.md'
  'docs/EggTrack_Phase3E_Invitations.md'
  'docs/EggTrack_Phase3F_Registration.md'
  'docs/EggTrack_Phase3G_Staging.md'
  'docs/EggTrack_Phase3H_Backend_Readiness.md'
  'docs/EggTrack_Phase3H_C_Routing.md'
  'docs/EggTrack_Phase3H_Completion.md'
  'docs/EggTrack_Phase3H_D_Auth_Callbacks.md'
  'docs/EggTrack_Phase4A_MongoDB_Integration.md'
  'docs/EggTrack_Postman_SignIn.md'
  'docs/EggTrack_Postman_SignIn.postman_collection.json'
  'frontend/src/api-base.js'
  'frontend/src/api.js'
  'frontend/src/callback-config.js'
  'frontend/src/customer-portal.js'
  'frontend/src/employees.js'
  'frontend/src/invitation-callback.js'
  'frontend/src/invitation-setup.js'
  'frontend/src/invitations.js'
  'frontend/src/main.js'
  'frontend/src/nosql.js'
  'frontend/src/registration-callback.js'
  'frontend/src/registration-review.js'
  'frontend/src/registrations.js'
  'frontend/src/style.css'
  'frontend/test/api-routing.test.js'
  'frontend/test/callback-config.test.js'
  'frontend/test/invitation.test.js'
  'frontend/test/registration.test.js'
  'frontend/vite.config.js'
  'supabase/README.md'
  'supabase/Supabase.sql'
  'supabase/initial_schema_reviewed.sql'
  'supabase/proposals/employee_auth_link.sql'
  'supabase/proposals/employee_auth_link_preflight.sql'
  'supabase/proposals/employee_invitations.sql'
  'supabase/proposals/employee_registrations.sql'
  'supabase/proposals/registration_rate_limit.sql'
  'supabase/verify_initial_schema.sql'
)
git add -- $releaseFiles
git status --short
git diff --cached --stat
git diff --cached --check
git diff --cached
```

If Windows Git again reports the Schannel credential error, retry the fetch only with the locally existing CA bundle and certificate verification enabled:

```powershell
git -c http.sslBackend=openssl -c http.sslCAInfo='C:/Users/Zenro/Documents/Codex/2026-11-03/d/work/git-ca-bundle.pem' fetch origin --prune
```

Re-run the secret scan on the staged content, including untracked files after staging, and inspect any findings privately before a separately user-directed commit. If new upstream commits appear, preserve your current edits and coordinate a normal merge/rebase on the feature branch after reviewing them. Never reset, discard changes or force-push to resolve this. Push only after review and explicit decision by the team; create a pull request for teammate review. No commit, push, merge, migration or deployment was performed by this preparation.
