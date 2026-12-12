# EggTrack initial database setup review

Reviewed locally on 22 November 2026. No live SQL, Supabase connection, GitHub access, commit, push or merge was performed.

## Files

- `Supabase.sql`: teammate's authoritative original, unchanged. SHA-256: `F28045F3BCACDED0080BE804EF110A5193C524D4539B4BC6E95C7D4645A5C84B`.
- `initial_schema_reviewed.sql`: initial installation for an empty Supabase application schema. Run once as project database owner, not as an application user.
- `verify_initial_schema.sql`: read-only verification queries; run separately after installation.

No existing source files were edited or deleted. The separate modular working copy under Documents/Codex was not merged into this repository.

## What changed in the SQL

Preserved all ten table definitions, including columns/types, ten primary keys, foreign keys, CHECK and UNIQUE constraints and their original referential actions. Preserved all twelve explicit indexes, the original `security_invoker` daily summary view, and both four-row reference-data inserts including original egg prices. Parent tables precede their dependants; indexes and the view follow their source tables.

Removed the destructive initialization statements. Removed `fn_check_sale_stock` and its trigger: the original only reads available stock, does not lock or deduct it, and cannot prevent concurrent overselling. Removed the unrestricted authenticated-user policies. Replaced the policy loop with ten explicit RLS-enable statements. Revoked privileges on these ten tables and the view from PUBLIC, anon and authenticated. No application policies or grants are added.

Retained existing `ON UPDATE CASCADE` / `ON DELETE CASCADE` foreign-key behavior: these define approved parent/child relationships; they are not database-reset commands. They do not make later manual deletion harmless.

The script retains BEGIN/COMMIT and uses SET LOCAL search_path. It deliberately uses CREATE TABLE rather than IF NOT EXISTS, so a second run fails instead of silently accepting a mismatched existing schema. It assumes PostgreSQL 15+ (security_invoker views) and the standard Supabase anon/authenticated roles. It does not install triggers, database RPCs, Auth mappings, packing, stock synchronization or concurrent-stock protection.

RLS with no policies and revoked API-role grants intentionally blocks ordinary client access. The database owner and privileged service roles are different: do not use their credentials in browser code. Before enabling the application, implement both narrowly scoped grants and reviewed RLS/authorization. See [Supabase RLS guidance](https://supabase.com/docs/guides/database/postgres/row-level-security).

## Differences that must be resolved before writes

| Area | Original SQL retained | Current frontend / required decision |
| --- | --- | --- |
| Inventory unit | Daily egg-unit balance: starting_stock + quantity_produced - quantity_sold | Available Eggs means usable, unpacked eggs; Available Trays is separate packed stock. One available_stock cannot represent both. |
| Packing | No packing relation or stock conversion | Packing 3 trays consumes 90 Available Eggs. No database constraint or operation currently enforces 30 eggs per tray. |
| Sales | quantity_sold and unit_price in egg units; view exposes eggs_sold | UI records trays and price per tray. Do not send tray counts directly into egg-unit columns or reinterpret original reference prices as tray prices. |
| Workflow | No production/inventory synchronization | 95 eggs -> pack 3 -> 5 eggs and 3 trays -> sell 2 -> 5 eggs and 1 tray is currently frontend-only. Need atomic database operations. |
| Size spelling | `Extra Large` constrained name | Frontend uses `Extra-Large`; map through stable size ID SZ04 or approve a coordinated constraint/seed change. No seed was silently renamed. |
| Expense text | VARCHAR(100), non-null, permits empty strings | Frontend trims and requires 1-200 characters. Decide whether to tighten UI to 100 or approve database widening with a nonblank check. |
| Employee identity | CHAR(8) business ID; single constrained position | Supabase Auth uses UUID identities. No auth.users link or multi-role permissions exist. Do not use employee.position or self-editable Auth metadata as an unreviewed privilege grant. |
| Money limits | NUMERIC(7,2) unit prices; NUMERIC(9,2) amounts/totals | Frontend allows unit prices up to PHP 1,000,000 and much larger aggregate totals. Align limits before writes. |
| IDs/history | Formatted business IDs and header/detail composite keys | Frontend creates UUID transaction IDs and timestamps. Need approved ID allocation, audit fields, retry/idempotency strategy and mapping. |
| Sale header | Optional customer, required Walk-in/Online type, positive total_amount | Current form has no buyer/type fields; sum of detail totals is not enforced against header total. Choose explicit mapping and transactional checks. |
| Reports | Daily egg-unit production/sales, revenue and expense totals | No tray balance report; net_profit_loss is only recorded sales minus recorded expenses, not full accounting profit. Empty new database gives zero report rows. |

Smallest changes to evaluate separately: map size IDs without changing tables; align expense/price limits; add a unique nullable employee Auth UUID link; approve representation for multiple responsibilities; add explicit packed-tray balances and an auditable packing representation. The ten-table baseline has no suitable packing history table, so that last decision needs schema approval rather than hiding packing in production. Any additive migration must also specify stock locking, operation order, idempotency and corrections. No speculative migration is included in this initial installation.

## Actual project and test status

This CSSC21 checkout uses HTML/CSS/vanilla JavaScript/Vite, browser record storage and the original combined frontend controller. Its Express backend implements only GET /api/health. It has no real database calls, transaction routes or Supabase authentication. Browser accounts still use localStorage passwords in this checkout; use no real passwords. Installing these tables does not change that behavior or make the existing login secure.

The environment template already provides empty Supabase URL/publishable/secret placeholders. Actual `.env` files are ignored. No credentials were read or added. The root package.json has lockfile-style contents, so use the module-specific commands below.

Executed locally:

- Existing frontend tests: 10 passed, 0 failed, including the 95-egg / 3-tray / 2-sale / PHP 500-expense scenario and invalid quantities, money, storage failures and stale-tab checks.
- Frontend Vite production build: passed, 7 modules. Build output placed outside the source checkout under Documents/Codex/2026-11-03/d/work/sql-review-20261122/frontend-dist.
- JavaScript syntax checks: frontend/src and backend/src passed.
- Backend health smoke check: an unmodified source copy ran on temporary port 43183, using already-installed matching dependencies from the separate working copy. GET /api/health returned HTTP 200 and {status:ok, application:EggTrack}. Process stopped afterward. Dependencies are not yet installed in this checkout's backend folder.
- SQL structural comparisons: all ten CREATE TABLE definitions, twelve indexes, view and seed statements match the original; all referenced parent tables appear first; ten RLS statements and no policies/reset statements/stock trigger remain.
- Original SHA-256 rechecked after file creation.

No PostgreSQL server/parser execution was available locally. SQL syntax and dependency order were reviewed statically; this is not proof of successful database installation. No live integration, real authentication, RLS-role execution, concurrent inventory or cross-user persistence test was run.

## Execute manually in Supabase

1. Open the Supabase dashboard and select **EggTrack Team -> EggTrack**. Check the project name before continuing. Do not create another project or connect GitHub.
2. Open **SQL Editor** in the project sidebar and choose **New query** (the + control where applicable). Name it `EggTrack initial reviewed schema`.
3. In VS Code open `supabase/initial_schema_reviewed.sql`, select all and copy. Paste the entire reviewed script into that new query. Do not paste the original Supabase.sql.
4. Check the SQL Editor connection targets the intended project and uses the project database owner (`postgres`). Confirm the public schema is still empty of application objects. If any listed objects already exist, stop and inspect them; this script is for initial installation only.
5. Review the full script: exactly ten CREATE TABLE statements, no reset statements, no unrestricted policies, no incomplete stock trigger, BEGIN at the start of executable SQL and COMMIT at the end.
6. Click **Run** once with the whole query (do not select only a fragment). Wait for the result. Success may display no rows returned because these are setup statements.
7. Open **Table Editor**, select schema **public**, and refresh. Verify: employee, egg_size, production, production_detail, inventory, customer, sale, sale_detail, expense_category and expense. The daily summary is a VIEW, not an eleventh table.
8. Open egg_size: four rows SZ01-SZ04, names Small/Medium/Large/Extra Large, original egg prices 6/7/8/9. Open expense_category: Chicken Feed, Supplies, Utilities, Other Farm Expenses.
9. In a separate SQL Editor query, paste `verify_initial_schema.sql`. Run its SELECT statements individually to inspect each result. Expect ten tables with rowsecurity=true, zero policies, false client privileges, the security_invoker view option, no stock trigger/function, and an empty daily report.
10. Keep RLS enabled. Owner visibility in Table Editor is not proof that authenticated application users can read the tables. Restricted access is expected until integration is reviewed.

If execution fails, record the FIRST error and its line. Do not run the original reset script. If the session reports an aborted transaction, run `ROLLBACK;` to end the failed transaction, then inspect what exists before retrying the corrected reviewed script. An existing-relation or duplicate-seed error may mean it has already been installed: verify instead of rerunning. A missing-role or unsupported-view-option error means the environment does not match the documented Supabase/PostgreSQL prerequisites; do not remove security protections to force success.

Dashboard operations are described in the [Supabase table guide](https://supabase.com/docs/guides/database/tables). None of the manual steps above have been performed by this review.

## Run the existing app locally

VS Code PowerShell, from the actual repository root:

```powershell
Set-Location 'C:\Users\Zenro\CSSC21\AngelNest_EggTracker-'
npm.cmd ci --prefix frontend
npm.cmd run dev --prefix frontend
```

Open the local address Vite prints (normally http://127.0.0.1:5173). Existing browser records belong to the original browser profile, hostname and port; changing the address does not migrate them.

In a second terminal at the same root:

```powershell
npm.cmd ci --prefix backend
npm.cmd run dev --prefix backend
```

The health endpoint is normally http://localhost:3000/api/health. It confirms Express is running only. Current frontend workflows do not need this health-only backend.

```powershell
npm.cmd test --prefix frontend
npm.cmd run build --prefix frontend
```

Next work needs review of the unit/packing schema, Auth employee mapping, role permissions, atomic inventory writes and migration of browser records. This baseline installation alone does not connect the application to Supabase.
