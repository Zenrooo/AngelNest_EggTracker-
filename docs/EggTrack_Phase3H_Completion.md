# Phase 3H-B — local readiness review (incomplete)

This phase has not completed hosted staging readiness. No hosted service, deployment, database migration, real Auth user or email was created. Existing uncommitted files remain untouched.

## A. Files changed

- `backend/src/staging-config.js`: extracted configuration inspection while preserving the actual staging startup fail-closed guard.
- `backend/test/staging-simulation.test.js`: checks fixture project-reference configuration, confirms the real startup guard remains active, and exercises an isolated Express app health/capability response with fake dependencies. This is not the real startup path and it does not use PostgreSQL.
- `docs/EggTrack_Phase3H_Completion.md`: this report.

## B–D. Hosted routing, API and callbacks

Express still binds to 127.0.0.1; the Vite development/preview proxy sends `/api` to local port 3000. The frontend uses relative `/api` and signup callback is built from the current frontend origin. The dedicated callback modules scrub credentials and validate callback type. A same-origin hosted reverse proxy, externally reachable controlled bind/PORT, deployment-specific callback validation, origin/CORS policy and trusted-proxy/rate-limit design remain to be implemented and tested. Do not expose the current backend directly.

## E. Simulation and safeguards

No successful end-to-end staging bootstrap using disposable PostgreSQL and fake Supabase was completed in this phase. The isolated app test is narrower: it checks liveness and disabled registration capability with fake dependencies. The actual `validateStagingConfig` still rejects staging startup, even for valid-looking settings. Phase 3H's shared-limiter and identity-adapter wiring are not proof of a functioning hosted staging service.

## F. Verification

Backend unit suite: 42 passed before the new simulation test was added; frontend unit suite: 31 passed; focused staging guard tests: 2 passed; new fixture simulation: 1 passed; frontend production build: passed. Other integration suites were not rerun during this phase; Phase 3H results are recorded in `EggTrack_Phase3H_Backend_Readiness.md` and are not represented as new runs.

## G. Remaining blockers

Implement and test hosted Express binding/routing, same-origin proxy or strict CORS, API and callback configuration, shared distributed abuse protection, and actual staging bootstrap with isolated PostgreSQL/fake Auth. Review schema preflight and migration proposals before any staging SQL. Confirm Auth/project/key/DB references belong to a separate staging project. Actual email and live approval remain unverified.

## H. Git collaboration plan

Local branch `main` is at `15186cb`, matching the locally cached `origin/main` (0 ahead/0 behind). This is not evidence of the current GitHub head: no fetch or remote inspection was performed. There are numerous preexisting modified/untracked application files, documentation, SQL proposals and tests. `.env`, `frontend/.env.local` and both `.env.staging.example` files are ignored; ignored examples must be reviewed before deciding how to include placeholder-only templates. Do not add `.postman`, `postman`, certificates or other untracked artifacts blindly.

Before committing: inspect `git status --short --untracked-files=all`, review each file and `git diff`, run a local secret scanner without printing values, fetch the remote and inspect the new commit graph, reconcile teammate changes without resetting or force-pushing, and explicitly `git add -- <reviewed paths>` only. Review `git diff --cached` and secret scan again before a user-directed commit/push. No secret scan or remote fetch was completed in this phase, so the tree is not certified clean. A prior database password appeared in conversation context; rotate it privately if still active.

## I. Next action

Complete the remaining local hosted configuration and full isolated bootstrap first. No Supabase dashboard or hosting action is needed yet. After those checks and user approval, independently create the separate staging project and manually review preflight SQL as described in the Phase 3H report.
