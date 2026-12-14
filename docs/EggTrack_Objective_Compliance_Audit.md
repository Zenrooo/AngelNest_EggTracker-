# EggTrack: Objective Compliance Audit (ITCC 33)

Audit date: 14 December 2026. Branch `feature/eggtrack-auth-and-customer-portal` at commit `21c49d4`, plus uncommitted changes: the Sales history disclosure text in `frontend/src/main.js` and the Objective 3 inventory display (section 7).

This audit changed no application code and no database records. The MongoDB checks were read-only queries (counts, indexes, field names).

**Update, 14 Dec 2026 (approved Objective 3 change):** the read-only `GET /api/inventory` query and the Inventory page were extended to show starting stock, produced, sold and available stock (section 7). No write path, permission or database record changed. Only the Objective 3 parts of this audit were updated.

## 1. Sources used

| Source | What it is |
|---|---|
| ITCC 33 Final Project Paper (dated 6 Dec 2026, local PDF) | Defines the general objective, the **eight specific objectives**, the data dictionary, the relations and the MongoDB section (Part VI). |
| CSCC 21 project proposal (Sept 2026, local PDF) | The earlier web-app proposal. Proposed MySQL, Render hosting and a tray-packing module. |
| ITCC 33 slide deck (17 slides, local PPTX) | Slides on the MongoDB implementation, including the shell CRUD run with `CUS-0011`. |
| Repository code, `supabase/` SQL, `README.md`, `docs/` | What the software actually does. |
| Local MongoDB `eggtrack_db` | Inspected read-only on 14 Dec 2026. |
| Team screenshots, 13–14 Dec 2026 | Live dashboard, production history, customer account, Supabase tables and auth users. |

**Evidence tags used below**

- **[R]** Read or queried by this audit (code, schema, MongoDB).
- **[S]** Team screenshot of the live environment.
- **[U]** Demonstrated by the team. Reported to the auditor, not re-run here.
- **[F]** Automated or fixture test recorded in `docs/`. These used disposable databases and fake Auth, not the live project.

## 2. What EggTrack actually is

| Layer | Implementation |
|---|---|
| Frontend | Vite multi-page site in vanilla JS. Public store (`/`, `/store.html`), customer sign-in and ordering (`/customer.html`), customer account (`/customer-portal`), staff portal (`/index.html`), employee registration (`/register`). |
| Backend | Node.js + Express REST API (`backend/src`). Every request is checked server-side. |
| Authentication | Supabase Auth (email + password, email confirmation, recovery). |
| **Operational database** | **Supabase PostgreSQL.** All production, inventory, sales, orders, customers, employees and expenses used by the app live here. |
| **NoSQL coursework database** | **MongoDB `eggtrack_db`** (local Community Server). Six collections with 60 sample documents. Used by the paper's Part VI and by the Manager-only "NoSQL Records" page. **Not synchronized with PostgreSQL.** |

**Architecture wording to use in the defense:**

> "EggTrack implements the proposed six-entity NoSQL database in MongoDB (eggtrack_db: employees, customers, productions, inventories, sales, expenses) for the ITCC 33 requirements. The operational web application separately uses PostgreSQL for live farm transactions, inventory updates, employee management and online ordering. The two databases are not synchronized."

MongoDB does not store live orders, is not the source of truth for the web application, and does not sync with PostgreSQL.

The ITCC 33 paper describes **only the MongoDB database**. It never mentions PostgreSQL, Supabase or the web application. This is the main discrepancy (see section 5).

## 3. Compliance matrix

| # | Objective (exact) | Status | Supporting implementation | Tables / collections | UI demonstration | Code files | Evidence still needed | Recommended action |
|---|---|---|---|---|---|---|---|---|
| 1 | To create a database that stores employee information and their assigned responsibilities | **VERIFIED** | Employee records (ID, names, position, contact, status). Position drives role-based permissions. Supabase accounts are linked to employee records. Manager-approved self-registration. | PG: `employee`, `employee_auth_link`, `employee_registration`. Mongo: `employees` | Employees page; Registration approvals; role-specific sidebar | `backend/src/employee-routes.js`, `employee-registrations.js`, `final-api.js` (staff gate, `roles`), `frontend/src/employees.js`, `registration-review.js` | Screenshot of the Employees list and one approval (approval was **[U]**) | Explain that "responsibilities" = position + the permissions tied to it |
| 2 | To maintain production records based on production dates, egg sizes, and quantities | **VERIFIED** | Production entry (today's date, quantity per size), history with From/To filter, stock added in the same transaction | PG: `production`, `production_detail`, `egg_size`. Mongo: `productions` | Egg Production page | `backend/src/farm-routes.js` (`POST /eggs`, `stock()`), `frontend/src/main.js` | None critical. Live history seen **[S]** (Dec 9 and Dec 13 records) | Mention that past dates are read-only by design |
| 3 | To monitor inventory levels, including starting stock, produced quantities, sold quantities, and available stock | **IMPLEMENTED BUT UNVERIFIED** | The database stores all four values per size per day, enforced by the CHECK constraint `ck_inventory_formula`, and updates them in every stock transaction. `GET /api/inventory` now returns the latest record per size with all four values, and the Inventory page shows them in a **"Latest inventory records"** table, next to the existing cards, full trays and loose eggs. | PG: `inventory` (`inventory_date`, `size_id`, `starting_stock`, `quantity_produced`, `quantity_sold`, `available_stock`), `egg_size`. Mongo: `inventories` | Inventory page → "Latest inventory records" panel; Dashboard; NoSQL page → `inventories` | `supabase/initial_schema_reviewed.sql:83-108`, `farm-routes.js:49` (`stock()`), `final-api.js` (`GET /api/inventory`), `frontend/src/main.js` (`inventoryRecords` view) | Manual check of the new table on the live data (not yet done; no browser test was run) | Check the table once, then demo it (Live Demo Guide step 5) |
| 4 | To maintain customer information for sales transactions | **VERIFIED** | Customer records (ID, name, contact), self-registration linked to a Supabase account, staff customer search, purchase history, walk-in sales without a customer | PG: `customer`, `customer_auth_link`, `sale.customer_id` (FK). Mongo: `customers` | Customers page (search, side panel, purchase history); customer "My account" | `backend/src/customer-routes.js`, `farm-routes.js:149-200`, `frontend/src/customers.js`, `customer-portal.js` | Screenshot of a customer's purchase history | None |
| 5 | To record sales transactions, including quantities sold, unit prices, and total amounts | **VERIFIED** | Walk-in sales and completed online orders create a `sale` plus `sale_detail` lines (quantity, unit price, line total). Prices come from the server. Stock is deducted in the same transaction. Double completion is blocked. | PG: `sale`, `sale_detail`, `customer_order*`. Mongo: `sales` | Sales page (form, history, filters, invoice); Customer Orders | `farm-routes.js:125` (`POST /sales`), `order-routes.js:23` (status change), `customer-routes.js:69` (`POST /orders`) | Recorded walk-through of Pending → Confirmed → Completed (**[U]**, plus **[F]** fixture) | Use the status vocabulary in section 4 |
| 6 | To organize and monitor the organization's operating expenses | **VERIFIED** | Expense entry (date, category, description, amount), history with search/category/date filters and a total, description correction, Manager-only delete. The dashboard shows revenue − expenses. | PG: `expense`, `expense_category`. Mongo: `expenses` | Expenses page; Dashboard financial summary; Reports → Expenses | `final-api.js:107-168`, `frontend/src/main.js` | None critical | Note that the UI corrects the description only (the API supports full correction) |
| 7 | To implement the proposed database using MongoDB | **NEEDS CLARIFICATION** | `eggtrack_db` implements all six proposed entities as collections with 60 documents and unique business-ID indexes. The calculated fields are consistent **[R]**. However, the working application runs on PostgreSQL and MongoDB is a separate, unsynchronized dataset. | Mongo: `employees`, `customers`, `productions`, `inventories`, `sales`, `expenses` | NoSQL Records page; MongoDB Compass / shell | `backend/src/nosql.js`, `frontend/src/nosql.js` | Agreement on how the panel reads "the proposed database" | Revise the paper (section 5, rows 1–3) and present the dual-database design openly. See section 4. |
| 8 | To demonstrate the basic Create, Read, Update, and Delete (CRUD) operations for managing database records | **VERIFIED** | Shell CRUD with `CUS-0011` documented in the slides (acknowledged / matched / deleted counts). The app page supports Create, Read, Update and Delete for documents it creates. The 60 originals are locked against edit and delete. | Mongo: all six collections | NoSQL Records page; Compass `_MONGOSH` panel | `backend/src/nosql.js:38-51`, `frontend/src/nosql.js` | App CRUD on the **real** `eggtrack_db` is untested (tests used a disposable DB **[F]**). Rehearse once. | Run the demo in `EggTrack_Live_Demo_Guide.md` §4 |

**Count:** VERIFIED 6 (1, 2, 4, 5, 6, 8) · IMPLEMENTED BUT UNVERIFIED 1 (3) · PARTIALLY MET 0 · NOT MET 0 · NEEDS CLARIFICATION 1 (7).

"VERIFIED" here means there is direct evidence that it worked on real data: live screenshots, a recorded run, or today's read-only database checks. It does **not** mean this audit re-ran every workflow. Re-check each one in your rehearsal.

## 4. Objective notes

### Objective 1: Employees
- PostgreSQL `employee` holds `employee_id` (`EMP-0000`), `fname`, `mname`, `lname`, `position`, `contact_no`, `status`. CHECK constraints restrict the format, positions and statuses (`initial_schema_reviewed.sql:18-37`).
- Positions: Farm Manager, Farm Worker, Inventory Staff, Sales Staff, Accountant. Each position maps to permissions enforced by the server (`final-api.js` `roles`, `farm-routes.js` `requireRole`). The sidebar hides links a role cannot use.
- Access: a Supabase account only becomes staff when it is linked to an **active** employee record (`employee_auth_link`). Self-registration creates a *request*. The Farm Manager picks the employee record and approves. The applicant never picks a role, and approval cannot create a Farm Manager (`employee-registrations.js:90-124`).
- Live evidence **[S]**: an Accountant signed in with Accountant-only navigation. The registration tables exist in the live database.

### Objective 2: Production
- `production` (date, employee) + `production_detail` (one row per size, quantity ≥ 0). One record can cover all four sizes.
- `POST /api/eggs` inserts the record and calls `stock()` per size inside one locked transaction, so inventory goes up at the same moment.
- Stock-changing records must use **today's date (Asia/Manila)**. History is read-only. Edit/delete exist only as Manager API routes for the same day; there is no UI for them.

### Objective 3: Inventory (implemented, awaiting manual check)
- Formula, enforced by the database CHECK constraint `ck_inventory_formula`:
  **Available Stock = Starting Stock + Quantity Produced − Quantity Sold**, i.e. `available_stock = starting_stock + quantity_produced − quantity_sold`, with every value ≥ 0 (`ck_inventory_starting`, `ck_inventory_produced`, `ck_inventory_sold`, `ck_inventory_available`).
- Database fields (PostgreSQL `public.inventory`): `inventory_id`, `inventory_date`, `size_id` (FK to `egg_size`), `starting_stock`, `quantity_produced`, `quantity_sold`, `available_stock`, `employee_id`. MongoDB `inventories` holds the same idea as `Inventory_ID`, `Inventory_Date`, `Size_ID`, `Unit_Price`, `Starting_Stock`, `Quantity_Produced`, `Quantity_Sold`, `Available_Stock`.
- There is one `inventory` row per size per day. The first write of a day creates the row and copies the previous available stock into `starting_stock`. Later writes that day add to `quantity_produced` / `quantity_sold` and recompute `available_stock` (`farm-routes.js` `stock()`).
- **Where it appears in the app:** Inventory page → **"Latest inventory records"** panel (below "Stock by size" and "Stock detail"). Columns: Date, Egg size, Starting stock, Produced, Sold, Available stock, one row per size in S, M, L, XL order, with the line "Available Stock = Starting Stock + Produced − Sold" above the table. Values are the **latest inventory record** per size: Produced and Sold are that date's quantities, **not all-time totals**. A missing value shows "—". The table scrolls inside its frame on small screens.
- **How completing an online order changes stock:** completing an order deducts the ordered eggs in the same database transaction that creates the sale (`order-routes.js`, `stock()`), which raises Sold and lowers Available for that size on today's inventory record. If today has no record yet for that size, a new one is created with Starting = the previous Available, Produced = 0 and Sold = the ordered eggs. If the eggs are not available, the whole completion is rolled back.
- Negative stock is blocked in three places: the customer order check (`customer-routes.js`), `stock()` (409 "Insufficient stock…"), and the CHECK `available_stock >= 0`.
- Trays: full trays = ⌊available ÷ 30⌋ and loose eggs = available mod 30, computed per size.
- Live consistency **[S]**: the dashboard showed 270 produced, 180 sold, 90 available. Revenue was ₱1,200 (= 120 Small × ₱6 + 60 Large × ₱8). That leaves 50 Small + 40 Large = 2 full trays + 30 loose eggs, which matches the screen.
- **Demo steps:** Live Demo Guide, Inventory step (table → one row's arithmetic → matching card, full trays and loose eggs → optional order completion marked LIVE WRITE).
- **Status:** IMPLEMENTED BUT UNVERIFIED. The code builds; the new table has not been checked in a browser against live data.

### Objective 4: Customers
- `customer` (`CUS-0000`, name, contact). `customer_auth_link` maps one Supabase account to one customer (both columns unique).
- **Separation from staff:**
  - Customer routes reject accounts that have an employee link (403 "This is a staff account").
  - Staff routes require an employee link (403 `EMPLOYEE_ACCESS_DENIED`).
  - Registration approval refuses accounts already linked to a customer.
  - The order migration refuses identities that have both links.
- Connection to sales: `sale.customer_id` is a foreign key to `customer` and is nullable for walk-ins. Online orders require a customer. Purchase history = completed sales for that customer (`farm-routes.js:163`, `customer-portal.js`).

### Objective 5: Sales and the order lifecycle

| Term | Meaning in EggTrack | Revenue? | Stock change? |
|---|---|---|---|
| **Pending order** | Customer submitted trays. Stock was checked at that moment but is **not reserved**. | No | No |
| **Confirmed order** | Staff accepted it. Still only a request. Can still be Rejected. | No | No |
| **Rejected order** | Closed without a sale. | No | No |
| **Completed order** | Eggs handed over. Completing it *creates* a recorded sale. | Yes (through the sale) | Yes |
| **Recorded sale** | A `sale` row with `sale_detail` lines. Created by a walk-in sale or by completing an order. This is the only thing counted as revenue. | Yes | Yes |

The completion transaction (`order-routes.js:23-62`), in order:
1. Lock all stock writers.
2. Re-check that the staff member is active and allowed.
3. Lock the order row and check that `Confirmed → Completed` is a legal move.
4. Insert the `sale`.
5. For each size, deduct stock (`stock()`) and insert the `sale_detail` line.
6. Set the order to Completed with its `sale_no`.
7. Write the status history.

Any failure (for example, not enough eggs) rolls back everything: no sale, no stock change, and the order stays Confirmed.

Double completion is blocked by:
- the row lock;
- the transition table (a second attempt gets 409 "already Completed");
- the constraint `(status='Completed') = (sale_no IS NOT NULL)`;
- `UNIQUE(sale_no)`.

**Plain explanation:** "Completing an order is all-or-nothing. The receipt, the stock deduction and the 'done' stamp are saved together, or none of them is saved."

### Objective 6: Expenses
- `expense` (`EXP-000000`, date, category FK, description, amount > 0, employee FK). Categories: Chicken Feed, Supplies, Utilities, Other Farm Expenses.
- Who can do what:
  - Manager and Accountant can add, list, filter and correct the description.
  - Only the Manager can delete (`final-api.js:164`), and the UI asks for confirmation first.
- The dashboard financial summary shows sales revenue − operating expenses = net result, across all dates. Live **[S]**: ₱1,200.00 − ₱1,376.50 = −₱176.50.

### Objective 7: MongoDB (special attention)

**Plain answer:** Objective 7 as written ("To implement the proposed database using MongoDB") is met by the MongoDB database `eggtrack_db`. Because the working web application uses PostgreSQL, confirm with the professor that this two-database interpretation is acceptable. Status stays NEEDS CLARIFICATION until then.

1. **Does MongoDB meet the objective as written?** For the *database the paper proposes*, yes. `eggtrack_db` has all six entities as collections, 10 documents each, typed fields (BSON Date, numbers), unique indexes on `Employee_ID`, `Customer_ID`, `Production_ID`, `Inventory_ID`, `Sale_ID` and `Expense_ID`, and consistent calculated fields. All verified read-only today **[R]**.
2. **Only partially?** It is partial if the objective is read as "EggTrack (the running system) uses MongoDB". The running system uses PostgreSQL for every operational record, and MongoDB holds sample data only.
3. **Does the paper claim MongoDB is the primary database?** Yes, implicitly. §1.2 says "The system will use MongoDB as its NoSQL Database Management System." The general objective says "develop a centralized NoSQL database." The paper mentions no other database.
4. **Discrepancy?** Yes, between the paper (MongoDB only) and the software you will demo (PostgreSQL + a separate MongoDB).
5. **Can it be explained without changing the architecture?** Yes. Say that the course database was designed, then implemented in MongoDB as Part VI requires. The same design was then built as a web application on PostgreSQL, because orders and stock need multi-table transactions, foreign keys and CHECK constraints. MongoDB stays as the documented NoSQL implementation, and the app's NoSQL page reads it directly.
6. **Revise the paper?** Yes. Add a short "Implementation architecture" paragraph and fix the wording in section 5 (rows 1–3). Do **not** migrate the app to MongoDB.
7. **Evidence MongoDB was really implemented:**
   - today's read-only inspection (6 collections, 60 originals, 0 leftover demo documents, unique indexes, consistent totals);
   - the slides' shell CRUD outputs;
   - `backend/src/nosql.js` (official driver, live queries);
   - the Phase 4A doc's 12 Dec inspection.

### Objective 8: CRUD
- **A. NoSQL Records page (Farm Manager only):**
  - Create: "Add document" → "Create document". This requires the unique index, which is present.
  - Read: list, "Search business ID", "View".
  - Update: "Save changes".
  - Delete: "Delete document", with a confirmation.
  - Edit and delete only match documents carrying `_eggtrack_coursework_created: true`, so **the 60 originals cannot be edited or deleted through the app** (`nosql.js:49-51`). A duplicate business ID returns 409.
- **B. Shell / Compass:** full CRUD with no app restrictions. Use only a temporary ID and always filter by it. Exact commands are in the demo guide §4.

## 5. Paper and system discrepancies

| # | Current wording (paper unless noted) | Recommended wording | Reason |
|---|---|---|---|
| 1 | §1.2 "The system will use MongoDB as its NoSQL Database Management System to store and organize business information…" | "EggTrack implements the proposed six-entity NoSQL database in MongoDB (eggtrack_db: employees, customers, productions, inventories, sales, expenses) for the ITCC 33 requirements. The operational web application separately uses PostgreSQL for live farm transactions, inventory updates, employee management and online ordering. The two databases are not synchronized." | The live system is PostgreSQL. Stating it prevents the panel from finding a contradiction. |
| 2 | General objective: "…develop a centralized NoSQL database…" | "…design a database for the business's production, inventory, sales, customer, employee and expense records and implement it as a NoSQL document database in MongoDB." | "Centralized" overstates what a separate sample dataset does. |
| 3 | §2.1 "MongoDB is used to store business information in collections and documents" | Add: "The web application uses PostgreSQL for operational data; MongoDB holds the coursework dataset." | Same as row 1. |
| 4 | Limitation 2: "The database does not include an automated online ordering or payment system" | "The MongoDB database does not include online ordering or payment. The web application accepts online order requests (Pending → Confirmed → Completed) but has no online payment." | The app now has online ordering. |
| 5 | Limitation 4: "Size_ID as a regular attribute rather than a separate Egg Size entity" | "True for the MongoDB documents. The PostgreSQL implementation uses an `egg_size` table referenced by foreign keys." | The app differs. |
| 6 | Limitation 5: "Each production and sales record represents only one egg size" | "True for the MongoDB documents. PostgreSQL uses detail tables (`production_detail`, `sale_detail`), so one record can hold several sizes." | The app differs. |
| 7 | Data dictionary: `Employee_Name`, `Contact_Number`, `Quantity_Produced` (Production), `Category`, `Description` | `Fname`/`Lname`, `Contact_No`, `Quantity`, `Category_Name`, `Expense_Desc` | These are the actual MongoDB field names [R]. |
| 8 | Table 5.1 sample employees (e.g. EMP-0001 "Marco Antonio Villareal", 09XX-XXX-2001, "Finance Staff", "Database Admin") | Copy the actual documents (EMP-0001 "Marco Reyes", 09XX-XXX-0001, "Accountant", "Database Administrator", no middle name), or label the table "illustrative" | A panelist comparing the paper with Compass will see different people. |
| 9 | Table 4.7 `Sale_Type` "Walk-in or Online", while the sample data and MongoDB use "Retail" | "Sale_Type (sample dataset: Retail; web application: Walk-in or Online)" | Internal inconsistency. |
| 10 | §6.2 / appendix collection names "Employees, Customers, Productions, Inventories, Sales, Expenses" | `employees`, `customers`, `productions`, `inventories`, `sales`, `expenses` | Actual names are lowercase [R]. |
| 11 | Expense category example "Chicken Feed, Supplies, Utilities, Other" | MongoDB: Feed, Utilities, Transportation, Packaging, Maintenance, Supplies. App: Chicken Feed, Supplies, Utilities, Other Farm Expenses. State which dataset each list belongs to. | Three different lists exist. |
| 12 | Unit prices ₱7 / ₱8 / ₱9 / ₱10 per egg (S / M / L / XL) | Add: "The web application's sample prices are ₱6 / ₱7 / ₱8 / ₱9 per egg." | The app seed prices differ. |
| 13 | Positions: Production Staff, Inventory Staff, Sales Staff, Finance Staff, Database Admin | "Web application roles: Farm Manager, Farm Worker (production), Inventory Staff, Sales Staff, Accountant. Database administration is done outside the app." | Role names differ. |
| 14 | §2.2 (3) "Inventory personnel maintain records of the available stock" | "Inventory is updated automatically by production and sales transactions. Inventory Staff view it read-only." | No manual stock edits exist in the app. |
| 15 | §2.3 B "Updating or correcting sales records" / "Deleting records when necessary and authorized" | "Sales are not editable after recording. Same-day corrections are Manager-only (API). Expense descriptions can be corrected; expenses can be deleted by the Manager. The NoSQL page edits and deletes only documents it created." | Matches the actual rules. |
| 16 | Table 4.2 "Customer – Sale: Not enforced" | "MongoDB: reference by Customer_ID, not enforced. PostgreSQL: foreign key, nullable for walk-in sales." | Clarify the two models. |
| 17 | Business name: paper says "hypothetical egg business"; the app shows **AngelNest Eggs**; README says **Golden Nest Poultry Farm** | Use one sentence: "The sample business appears as *AngelNest Eggs* in the web application." Align the README title. | Three names for one business. |
| 18 | CSCC 21 proposal: MySQL, Render hosting, tray-packing module, and success criteria about "tickets", "technicians" and "hardware/software/network" categories | PostgreSQL (Supabase); runs locally, no public hosting; trays are computed from available eggs (30 per tray); rewrite the success criteria for EggTrack | The success criteria were copied from another project. Fix this if CSCC 21 material is shown. |
| 19 | Table 3.1 and Table 4.1 columns appear shifted in the PDF | Re-check the table layout | Rows don't line up with their descriptions. |

Claims the software **cannot** support (avoid saying them):
- "MongoDB is EggTrack's live database."
- "EggTrack is deployed online."
- "Customers pay online."
- "Inventory staff edit stock."
- "Sales can be edited."
- "Reports give daily/weekly/monthly summaries" (date-range summaries were not built).
- "The Inventory table shows total eggs produced and sold." (It shows the latest inventory record per size; the all-time totals are on the dashboard.)

### Paper corrections still needed

The paper is not in this repository, so it was not edited. Make these changes in your copy (details and reasons in the table above):

1. **New paragraph after §1.2 ("Implementation architecture"), and §2.1:** add the architecture wording from section 2 word for word. Remove any sentence that implies MongoDB runs the web application.
2. **General objective:** replace "develop a centralized NoSQL database" with the row 2 wording.
3. **Limitation 2:** say the MongoDB database has no online ordering, but the web application accepts online orders (Pending → Confirmed → Completed) with no online payment.
4. **Limitations 4 and 5:** mark them as true for the MongoDB documents only; the PostgreSQL app uses an `egg_size` table and detail tables with several sizes per record.
5. **Table 5.1 (sample employee documents):** replace the rows with the real `eggtrack_db.employees` documents (for example EMP-0001 "Marco Reyes", 09XX-XXX-0001), or caption the table "Illustrative sample, not the loaded data".
6. **Table 4.7 `Sale_Type`:** write "sample dataset: Retail; web application: Walk-in or Online".
7. **Data dictionary tables:** use the real field names `Fname`/`Lname`, `Contact_No`, `Quantity`, `Category_Name`, `Expense_Desc`.
8. **§6.2 and the appendix collection list:** use lowercase names `employees`, `customers`, `productions`, `inventories`, `sales`, `expenses`.
9. **Expense categories, unit prices and positions:** say which list belongs to MongoDB and which to the web app (rows 11–13).
10. **§2.2 (3) and §2.3 B:** inventory is updated automatically by production and sales; sales are not editable (rows 14–15).
11. **Table 4.2 "Customer – Sale":** MongoDB reference not enforced; PostgreSQL foreign key, nullable for walk-ins.
12. **Business name:** one sentence naming *AngelNest Eggs* as the web application's sample business.
13. **Tables 3.1 and 4.1:** fix the shifted columns.
14. **CSCC 21 proposal (only if shown):** PostgreSQL instead of MySQL, no public hosting, trays computed from eggs, and success criteria rewritten for EggTrack.

## 6. Defense readiness

| Question | Status | Basis |
|---|---|---|
| Backend runs | Not re-run in this audit | Live screenshots 14 Dec show the app working **[S]** |
| Frontend builds | Yes | `vite build` passed today **[R]** |
| Staff sign-in | Shown | Accountant session **[S]**; staff sign-in **[U]** |
| Customer sign-in | Shown | Customer "My account" page **[S]** |
| Catalog shows real stock | Implemented | `GET /api/public/catalog` (no login) reads the latest inventory and shows whole trays only. Verify live. |
| Customers place orders; staff confirm/complete; sale + stock update | Team-demonstrated | **[U]**; fixture **[F]** (stock fell by 30, ₱180 purchase) |
| Employee request + Manager approval | Team-demonstrated | **[U]**; tables live **[S]** |
| Role-specific navigation | Shown | Accountant view **[S]**; code **[R]** |
| Expenses, production, dashboard | Shown | Live dashboard totals consistent **[S]** |
| MongoDB connected locally | Yes | Service running, port 27017, `eggtrack_db` reachable **[R]** |
| MongoDB CRUD | Shell: documented; app: fixture-tested only | Slides; **[F]** |
| 60 originals preserved | Yes | 10 per collection, 0 interface-created **[R]** |
| Defense screenshots | Partial | Mixed with personal screenshots. Order lifecycle, Inventory page, NoSQL CRUD and Compass shots still needed. |
| Paper matches software | No | Section 5 |
| Real email / deployment | Unresolved | Supabase built-in email only reaches project team members and is rate-limited (README §6). Staging and public hosting are blocked (`EggTrack_Phase5A_Staging_Verification.md`). |

**Serious blockers:** none in the code. The risks are the paper mismatch (section 5), the new Objective 3 inventory table not yet checked manually, live-environment dependencies (internet, Supabase, local MongoDB), and the fact that demo writes go into the **live** Supabase database (the dashboard labels it PRODUCTION).

## 7. Objective 3 change (approved and implemented 14 Dec 2026)

- **Backend (`backend/src/final-api.js`, `GET /api/inventory`):** same endpoint, same staff authorization, static SQL with no user input. Still one row per size (the latest inventory record).
  - Before: `size_id`, `inventory_date`, `available_stock`.
  - After: `size_id`, `size_name`, `inventory_date`, `starting_stock`, `quantity_produced`, `quantity_sold`, `available_stock` (join to `egg_size` for the name).
- **Frontend (`frontend/src/main.js`, `frontend/src/staff.css`):** new "Latest inventory records" panel on the Inventory page. The cards, Stock detail table, tray and loose-egg calculations, badges and permissions are unchanged.
- No write path, stock calculation, permission or database record changed. Not committed. Not browser-tested: **IMPLEMENTED BUT UNVERIFIED** until the team checks it.
