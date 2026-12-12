# Phase 3H-C — hosted routing

## A. Problems found

Express listened only on 127.0.0.1. Vite's local proxy was the only backend route, and the frontend and public registration-capability check used hardcoded relative `/api` requests. There was no CORS policy for a frontend and backend on distinct origins. The Phase 3G staging startup guard intentionally blocks staging; it remains in place.

## B. Files changed

Backend: `src/host-routing.js` (new), `src/final-api.js`, `src/server.js`, `test/host-routing.test.js` (new). Frontend: `src/api-base.js` (new), `src/api.js`, `src/registrations.js`, `vite.config.js`, `test/api-routing.test.js` (new). This report is new. Existing work remains uncommitted.

## C. Backend configuration

`PORT` remains configurable, 1–65535, default 3000. `HOST` accepts `127.0.0.1` or `0.0.0.0`; it defaults to local loopback, or 0.0.0.0 when EGGTRACK_ENVIRONMENT=staging. `CORS_ALLOWED_ORIGINS` is a comma-separated allowlist of exact HTTPS origins such as `https://eggtrack-staging.example.test`; it is required by routingConfig in staging. It cannot contain wildcards, paths, credentials or localhost. Set hosting configuration privately when staging is actually enabled; do not embed database credentials in frontend configuration.

The existing `/api/health` liveness route, authentication and API errors remain. The application does not trust forwarded proxy headers; its existing IP limiter is process-local. Proxy-aware and shared public abuse protection remain separate work. No cookies or cross-origin credentials are enabled by CORS. Note: the staging startup guard runs first and still prevents the staging server from starting, so the hosted configuration is verified with local fixtures, not with real staging startup.

## D. Frontend API configuration

Local development leaves `VITE_API_BASE_URL` unset and uses Vite's existing `/api` proxy. A staging build (`npm.cmd run build --prefix frontend -- --mode staging`) requires `VITE_API_BASE_URL=https://eggtrack-api.example.test` or another explicit HTTPS backend origin. Paths, query strings, credentials, non-HTTPS and localhost are rejected. Both bearer-authenticated API calls and registration capability checks use the configured origin. It contains no private key. Changing the setting requires a rebuild.

## E. CORS behavior

When configured, only listed origins receive `Access-Control-Allow-Origin`; unlisted origins receive 403. Successful preflights allow GET, POST, PUT, PATCH and DELETE and only Authorization, Content-Type and Idempotency-Key. Unsupported preflight methods/headers receive 403. `Vary` headers are set; no wildcard or Access-Control-Allow-Credentials header is emitted. Requests without an Origin continue to the normal routes and authorization. CORS is browser policy, not authentication; protected routes still require a verified session. With no local allowlist, the local same-origin Vite proxy continues unchanged.

## F–G. Verification

Backend unit suite: 45 passed, including local/host configuration, health, allowed/disallowed origins, allowed/denied preflight and protected-route checks. Frontend suite: 33 passed, including local and staging API URL selection, invalid staging URLs and capability routing. Normal production build passed. A staging build without `VITE_API_BASE_URL` failed as intended; a staging build with the placeholder HTTPS API origin passed. The normal build was restored after that fixture build. No production/staging Supabase was contacted.

## H. Remaining blockers

This routing milestone does not deploy a service or remove the staging guard. Complete and separately verify Supabase callback configuration, SPA callback fallback, isolated staging bootstrap, approved schema/grants, project separation, server-only identity adapter, database credentials, shared abuse controls and live email/authorization. A valid staging routing configuration alone is not a running staging deployment. No SQL, real users, deployment, Git commit or push occurred.
