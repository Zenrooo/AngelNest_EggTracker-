# EggTrack: Final Defense Reviewer (ITCC 33)

For the whole group. Everyone should be able to explain every part, not only their own module. The evidence and status details are in `EggTrack_Objective_Compliance_Audit.md`.

---

## A. One-minute introduction (spoken)

> "Good morning. We're presenting EggTrack, a database application for a small egg production and distribution business. In the web app the business is called AngelNest Eggs.
>
> A farm like this usually tracks eggs collected, stock, sales and expenses in notebooks or separate spreadsheets. The numbers drift apart, and nobody knows the real stock or profit.
>
> For ITCC 33 we designed a database for six entities (employees, production, inventory, customers, sales and expenses) and implemented it in MongoDB with six collections and sixty sample documents, including CRUD operations.
>
> In short: EggTrack implements the proposed six-entity NoSQL database in MongoDB (eggtrack_db: employees, customers, productions, inventories, sales, expenses) for the ITCC 33 requirements. The operational web application separately uses PostgreSQL for live farm transactions, inventory updates, employee management and online ordering. The two databases are not synchronized. We chose PostgreSQL for the live app because orders and stock need strict multi-table transactions, and the app's NoSQL page can open MongoDB directly. We'll show both."

## B. The problem EggTrack solves

- Production, stock, sales and expenses live in different places, so totals don't reconcile.
- Stock is counted by hand, so it is easy to oversell.
- Revenue and expenses are never put side by side, so there is no reliable profit figure.
- EggTrack keeps one record of each event. Stock is updated automatically when eggs are produced or sold, and the dashboard shows revenue − expenses.

## C. Architecture

```
Browser (Vite, HTML/CSS/vanilla JS)
  ├─ Public store /, /store.html      → no login (catalog only)
  ├─ Customer /customer.html, /customer-portal
  └─ Staff /index.html, /register
        │  HTTPS + Supabase session token
        ▼
Express REST API (backend/src)
  ├─ verifies the token with Supabase Auth
  ├─ maps the account → employee link (staff) or customer link (customer)
  ├─ checks the role, then runs parameterized SQL in transactions
  ├──► Supabase PostgreSQL  (operational data: all live records)
  └──► MongoDB eggtrack_db  (coursework dataset, Farm Manager only, not synced)
```

- The browser never queries the database directly. Row Level Security is on with **no client policies**, and the browser roles have their privileges revoked. All access goes through the API.
- PostgreSQL tables:
  - from the paper's six entities: `employee`, `production` + `production_detail`, `inventory`, `customer`, `sale` + `sale_detail`, `expense`;
  - lookups: `egg_size`, `expense_category`;
  - accounts and ordering: `employee_auth_link`, `customer_auth_link`, `employee_registration`, `customer_order` + `customer_order_detail` + `customer_order_status_history`.
- MongoDB collections: `employees`, `customers`, `productions`, `inventories`, `sales`, `expenses` (10 documents each).
- **Wording to use:** "EggTrack implements the proposed six-entity NoSQL database in MongoDB (eggtrack_db: employees, customers, productions, inventories, sales, expenses) for the ITCC 33 requirements. The operational web application separately uses PostgreSQL for live farm transactions, inventory updates, employee management and online ordering. The two databases are not synchronized."

## D. The eight objectives in one line each

| # | How EggTrack meets it | Status |
|---|---|---|
| 1 | Employee records with position and status. Position decides permissions. Accounts are linked only by the Manager. | Verified |
| 2 | Production by date and size, with history and a date filter. Stock is added automatically. | Verified |
| 3 | Inventory stores starting / produced / sold / available per size per day, with the formula enforced by the database. The Inventory page's **"Latest inventory records"** table shows all four for each size's latest record. | Implemented, not yet verified (check it before the defense) |
| 4 | Customer records, self-registration linked to a login, search and purchase history. | Verified |
| 5 | Sales with quantity, unit price and totals. Online orders become sales only when completed. | Verified |
| 6 | Expenses with categories and filters. Revenue − expenses on the dashboard. | Verified |
| 7 | MongoDB `eggtrack_db` implements the six entities. The live app uses PostgreSQL (explain why). | Needs clarification |
| 8 | CRUD in the MongoDB shell and on the app's NoSQL page. The originals are protected. | Verified |

## E. Customer ordering workflow

1. The customer opens the store and sees sizes, prices and trays available. Only whole trays are offered (1 tray = 30 eggs).
2. They sign in or sign up (email confirmation required), complete their profile, enter "Trays to order", and select **Place order**.
3. The server re-checks stock and prices on its side and saves the order as **Pending**. Stock is **not** deducted or reserved.
4. Staff open **Customer Orders** and select **Confirm**. It is still not a sale.
5. When the eggs are handed over, staff select **Complete order**. In one transaction the server creates the sale, deducts stock and marks the order Completed with its sale number.
6. The customer's account then shows the order as Completed and lists it under Purchase History.

If stock ran out between ordering and completion, completion fails with "Not enough … eggs in stock". Nothing is saved, the order stays Confirmed, and staff can record production or reject the order.

## F. Employee approval system

1. A new employee signs up at `/register` and verifies their email. Employee and customer accounts must use different emails.
2. They request access with their name. The request grants **nothing** by itself.
3. The Farm Manager checks the person's identity offline, picks the matching **existing employee record**, and selects **Approve registration**.
4. The server links the account to that record (`employee_auth_link`). The role comes from the record's position. Applicants never choose a role, and approval cannot create a Farm Manager.
5. An Inactive employee is refused at sign-in, even with a valid password.

## G. Inventory calculation

```
available_stock = starting_stock + quantity_produced − quantity_sold      (per size, per day)
starting_stock (today) = available_stock of the latest earlier day
full trays = floor(available ÷ 30)        loose eggs = available mod 30
```

- The database rejects any row that breaks the formula or goes below zero (CHECK constraints `ck_inventory_formula`, `ck_inventory_available` and the ≥ 0 checks).
- Every stock change runs inside a locked transaction, so two staff saving at once cannot both use the same eggs.
- **Fields:** PostgreSQL `inventory` has `inventory_date`, `size_id`, `starting_stock`, `quantity_produced`, `quantity_sold`, `available_stock`. MongoDB `inventories` has `Inventory_Date`, `Size_ID`, `Starting_Stock`, `Quantity_Produced`, `Quantity_Sold`, `Available_Stock`.
- **On screen:** Inventory page → "Latest inventory records": Date, Egg size, Starting stock, Produced, Sold, Available stock, one row per size (S, M, L, XL), with the formula written above the table. These are the **latest record's** figures for that date, not all-time totals (those are on the dashboard).
- **Completing an online order:** the ordered eggs are deducted in the same database transaction that creates the sale. On today's record for that size, Sold goes up and Available goes down by the ordered eggs. If today has no record yet, a new one starts with Starting = the previous Available.

## H. Limitations and future improvements (say these honestly)

| Limitation | Possible improvement |
|---|---|
| Runs locally, against a hosted Supabase project; not publicly deployed | HTTPS hosting (see README §7) |
| Supabase built-in email only reaches project team members and few per hour | Custom SMTP |
| MongoDB is a separate sample dataset, not synchronized | One-way export or reporting sync |
| Inventory screen shows only the latest record per size, not the day-by-day inventory history | A dated inventory history view |
| Stock records can only be dated today; sales can't be edited in the UI | Manager correction screen with an audit trail |
| Expenses: only the description can be corrected in the UI | Full edit form (the API already supports it) |
| Pending orders don't reserve stock | Reservation with expiry |
| No online payment; pickup/delivery is arranged offline | Payment gateway |
| Lists show the latest 500 records; no date-range summary reports | Server-side paging and period summaries |

## I. Closing statement (tied to the objectives)

> "To sum up: we designed EggTrack's database around six entities and implemented it in MongoDB with sixty documents, showing create, read, update and delete. That's objectives 7 and 8.
>
> We then used the same design for a working application on PostgreSQL. It stores employees and their roles, production by date and size, inventory with the starting-plus-produced-minus-sold formula, customers, sales with unit prices and totals, and expenses with a profit summary. That covers objectives 1 to 6.
>
> On the Inventory page you can see starting stock, produced, sold and available stock for each size's latest record, and the numbers follow the same formula the database enforces. Thank you."

---

## J. Database concepts with EggTrack examples

| Concept | Meaning | EggTrack example |
|---|---|---|
| Primary key | Uniquely identifies a row or document | `sale.sale_no` (`SAL-000123`); `customer.customer_id`. In Mongo: `_id`, plus a unique index on `Customer_ID` |
| Foreign key | A column that must match a key in another table | `sale.customer_id → customer`, `sale_detail.size_id → egg_size`, `expense.category_id → expense_category` |
| Referential integrity | No reference may point at a missing row | You can't record a sale for customer `CUS-9999` if that customer doesn't exist |
| Composite key | Key made of two columns | `sale_detail (sale_no, size_id)`: one line per size per sale |
| CHECK constraint | A rule every row must satisfy | `available_stock = starting_stock + quantity_produced − quantity_sold`; `amount > 0` |
| UNIQUE constraint | No duplicates allowed | One inventory row per `(inventory_date, size_id)`; one login per customer |
| Transaction | Several changes that succeed or fail together | Completing an order: sale + lines + stock + order status |
| Lock | Stops two writers changing the same data at once | Advisory lock for all stock writes; `FOR UPDATE` on the order row |
| Document | A JSON-like record in MongoDB | `{Customer_ID:"CUS-0001", Customer_Name:"Juan Dela Cruz", Contact_No:"09XX-XXX-1001"}` |
| Collection | A group of documents (similar to a table) | `customers`, `sales` |

**SQL vs NoSQL in one breath:** "SQL stores rows in tables with a fixed schema and enforced relationships, which is great for money and stock. NoSQL (MongoDB) stores flexible JSON-like documents in collections. It's easy to model and change, but relationships and totals are mostly up to the application."

## K. MongoDB collections (actual field names)

| Collection | Fields (all 10 documents) |
|---|---|
| `employees` | `Employee_ID`, `Fname`, `Lname`, `Position`, `Contact_No`, `Status` |
| `customers` | `Customer_ID`, `Customer_Name`, `Contact_No` |
| `productions` | `Production_ID`, `Production_Date` (Date), `Size_ID`, `Quantity`, `Employee_ID` |
| `inventories` | `Inventory_ID`, `Inventory_Date` (Date), `Size_ID`, `Unit_Price`, `Starting_Stock`, `Quantity_Produced`, `Quantity_Sold`, `Available_Stock` |
| `sales` | `Sale_ID`, `Sale_Date` (Date), `Sale_Type`, `Customer_ID`, `Employee_ID`, `Size_ID`, `Quantity_Sold`, `Unit_Price`, `Total_Amount` |
| `expenses` | `Expense_ID`, `Expense_Date` (Date), `Category_Name`, `Expense_Desc`, `Amount`, `Employee_ID` |

- Each collection has a unique index on its business ID.
- Sizes are `S`, `M`, `L`, `XL`. The sample `Sale_Type` is `Retail`.
- Checked on 14 Dec 2026: every inventory document satisfies the formula, every sale satisfies Total = Quantity × Unit Price, and every reference points to an existing customer or employee.

## L. CRUD

- **Create:** add a new document or row (`insertOne` / `INSERT`).
- **Read:** retrieve it (`find` / `findOne` / `SELECT`).
- **Update:** change fields (`updateOne` with `$set` / `UPDATE`).
- **Delete:** remove it (`deleteOne` / `DELETE`).

In EggTrack's NoSQL page, all four work on documents created there. The 60 originals are read-only, so a demo can never damage the sample data. In the shell everything is allowed, so always filter by the temporary ID.

---

## M. Panel questions and answers

**1. Why did you choose PostgreSQL?**
- **Simple:** Orders and stock involve money, so we needed strict rules: foreign keys, CHECK constraints and transactions. PostgreSQL gives those, and Supabase adds hosted Auth.
- **Technical:** Completing an order touches four tables at once. Only a transaction keeps them consistent. Constraints like `ck_inventory_formula` stop bad data even if the code has a bug.
- **Evidence:** `supabase/initial_schema_reviewed.sql`, `backend/src/order-routes.js`.

**2. Why did you also implement MongoDB?**
- **Simple:** ITCC 33 requires a NoSQL implementation of our design. We built `eggtrack_db` with six collections and sixty documents and showed CRUD on it.
- **Technical:** We kept it separate so coursework edits can never change live stock or revenue. The app reads it through the official MongoDB driver.
- **Evidence:** `backend/src/nosql.js`; MongoDB Compass.

**3. What is the difference between SQL and NoSQL?**
- **Simple:** SQL is tables, fixed columns and enforced relationships. NoSQL is flexible documents grouped in collections.
- **Technical:** SQL normalizes data and joins at query time (`sale` ↔ `sale_detail`). MongoDB documents can embed data, and validation and references are optional or done in the app. Our Mongo sales keep one size per document.
- **Evidence:** schema vs the `sales` collection.

**4. Why is MongoDB separate from operational data?**
- **Simple:** So a classroom CRUD demo can't change real stock or revenue, and so the live app doesn't depend on a second database.
- **Technical:** No sync job exists. If MongoDB is down, only the NoSQL page shows "unavailable"; every other route still works.
- **Evidence:** `nosql.js` (`/status` returns 503 only for that module).

**5. How are the six collections structured?**
- **Simple:** One collection per entity, ten documents each, each with a unique business ID.
- **Technical:** See table K. Dates are BSON Date and amounts are numbers. References like `Employee_ID` are stored as strings and not enforced by MongoDB.
- **Evidence:** Compass → `eggtrack_db` → Indexes tab.

**6. What are the advantages and disadvantages of each database?**
- **Simple:** PostgreSQL is strict and safe for transactions, but changing the schema takes planning. MongoDB is flexible and quick to model, but integrity is up to us.
- **Technical:** PG has ACID, foreign keys, CHECK and joins. MongoDB has a flexible schema and horizontal scaling. Multi-document transactions exist but are less natural, and there are no foreign keys.

**7. What is CRUD?**
- **Simple:** Create, Read, Update, Delete: the four basic things you do with records.
- **Technical:** `insertOne`, `find`/`findOne`, `updateOne` with `$set`, `deleteOne`.
- **Evidence:** the demo guide §4.

**8. What is the difference between relational tables and documents?**
- **Simple:** A table row has fixed columns and links to other tables by keys. A document is a self-contained JSON object whose fields can vary.
- **Technical:** In PG, a sale with two sizes is one `sale` row plus two `sale_detail` rows. In our Mongo design it's one document per size.

**9. How do you prevent duplicate records?**
- **Simple:** Primary keys and unique rules in both databases.
- **Technical:**
  - PG: PKs with format checks, `UNIQUE(inventory_date, size_id)`, a unique customer–login link, and `UNIQUE(sale_no)` on orders.
  - Mongo: unique indexes on business IDs. A duplicate gets `E11000` in the shell, or "Business ID already exists" in the app.
  - The expense form also warns about a likely duplicate entry.
- **Evidence:** schema; `nosql.js`.

**10. How do database relationships work here?**
- **Simple:** An employee records many productions, sales and expenses. A customer has many sales. Each sale has lines per egg size.
- **Technical:** These are 1:M relationships via foreign keys (`employee_id`, `customer_id`, `size_id`). `customer_id` is nullable because walk-in buyers may be anonymous.

**11. What is a primary key?**
- **Simple:** The column that uniquely identifies each record, like `EMP-0001`.
- **Technical:** It is NOT NULL, unique and indexed. We also check its format with CHECK, e.g. `^EMP-[0-9]{4}$`.

**12. What is a foreign key?**
- **Simple:** A column that must match a primary key in another table, like `sale.customer_id`.
- **Technical:** The database refuses inserts and updates that would point at a missing row.

**13. What is referential integrity?**
- **Simple:** Every reference points at something that really exists.
- **Technical:** PG enforces it through foreign keys. MongoDB doesn't; we checked it manually (0 broken references on 14 Dec).

**14. What is a transaction?**
- **Simple:** A group of changes that all succeed or all fail.
- **Technical:** `BEGIN … COMMIT`. Any error triggers `ROLLBACK`. We use one for every stock change (production, sale, order completion).
- **Evidence:** `farm-routes.js` `locked()`.

**15. How do you avoid negative inventory?**
- **Simple:** The server checks stock before saving, and the database itself refuses negative stock.
- **Technical:**
  - `stock()` locks the latest inventory row and rejects the change if available − sold < 0 (409).
  - CHECK `available_stock >= 0` is the last line of defense.
  - Customer orders are also checked when placed.
- **Evidence:** `farm-routes.js:49`.

**16. What happens when an order fails?**
- **Simple:** Nothing is saved. No sale, no stock change, and the order stays Confirmed with a clear message.
- **Technical:** An error inside the transaction rolls everything back. Staff see "Not enough Large eggs in stock to complete this order (needs 60). Record production first, or reject the order."

**17. What if two staff members complete the same order?**
- **Simple:** Only the first one works. The second gets "already Completed".
- **Technical:**
  - An advisory lock serializes stock writes, and the order row is locked `FOR UPDATE`.
  - The allowed-transition table only permits Confirmed → Completed.
  - A constraint ties Completed to having exactly one `sale_no`, and `sale_no` is UNIQUE.
- **Evidence:** `order-routes.js:23-62`.

**18. How do employees obtain access?**
- **Simple:** They sign up and verify their email, then the Farm Manager approves and links them to their employee record.
- **Technical:** `employee_registration` (pending/approved/rejected). Approval inserts `employee_auth_link`. A Manager-sent invitation is an alternative path.

**19. How are roles assigned?**
- **Simple:** By the position on the employee record, which only the Farm Manager edits. Nobody picks their own role.
- **Technical:** The server reads the position on every request. Approving a registration cannot link to a Farm Manager record.

**20. How does Supabase Authentication work?**
- **Simple:** Supabase checks the email and password and gives the browser a signed session token. Our server verifies that token on every request.
- **Technical:** It uses JWT access tokens. The backend calls Supabase to validate the token, then looks up `employee_auth_link` or `customer_auth_link`. The session is kept in `sessionStorage` (per tab).

**21. What is role-based access control?**
- **Simple:** What you can do depends on your role.
- **Technical:**

  | Role | Can do |
  |---|---|
  | Farm Manager | Everything, including Employees and NoSQL |
  | Farm Worker | Record production |
  | Inventory Staff | View only |
  | Sales Staff | Sales, customers, customer orders |
  | Accountant | View sales, manage expenses |

  The server returns 403 for anything else, and the sidebar hides those links.
- **Evidence:** `final-api.js` `roles`; `farm-routes.js` `requireRole`.

**22. Why can't customers access the staff dashboard?**
- **Simple:** Staff pages need an account linked to an active employee record. Customer accounts aren't linked to one.
- **Technical:** Staff routes return 403 `EMPLOYEE_ACCESS_DENIED`, and the staff sign-in page explains "This is a customer account. Use Customer sign in instead." Customer routes reject staff-linked accounts with 403 `EMPLOYEE_ACCOUNT`.

**23. What happens when MongoDB is unavailable?**
- **Simple:** Only the NoSQL page shows "unavailable". Sales, stock and everything else keep working.
- **Technical:** The connection is lazy with short timeouts and errors return 503 inside that router only. Recovery doesn't need a restart.

**24. Is EggTrack already deployed?**
- **Simple:** Not publicly. It runs on our computer and connects to a hosted Supabase project for login and data. MongoDB runs locally.
- **Technical:** Hosting steps are documented (README §7). Staging acceptance and custom email are still pending.

**25. What are the limitations of your project?** See section H. Lead with: MongoDB isn't synchronized, there's no public deployment, the Inventory page shows only each size's latest record (no day-by-day history), there's no online payment, and email delivery is limited.

**26. Did you meet all eight objectives?**
- **Simple:** "Objectives 1, 2, 4, 5, 6 and 8 are demonstrated. For Objective 3, the Inventory page shows starting stock, produced, sold and available stock for each size. Objective 7 as written, implementing the proposed database in MongoDB, is met by `eggtrack_db`; our live app separately uses PostgreSQL, which we're open about."
- **Before the defense:** check the new Inventory table yourselves (Objective 3 is implemented but not yet verified), and confirm with the professor that the two-database reading of Objective 7 is acceptable.
- **Evidence:** the audit document.

**27. How does EggTrack monitor inventory (Objective 3)?**
- **Simple:** Every size has an inventory record per day with starting stock, eggs produced, eggs sold and available stock. The Inventory page shows the latest record for each size, and the database refuses any record where Available isn't Starting + Produced − Sold.
- **Technical:**
  - Table `inventory`: `inventory_date`, `size_id`, `starting_stock`, `quantity_produced`, `quantity_sold`, `available_stock`; CHECK `ck_inventory_formula`.
  - `GET /api/inventory` returns the latest record per size (`DISTINCT ON (size_id) … ORDER BY inventory_date DESC`), read-only.
  - Production adds to Produced; a walk-in sale or a completed online order adds to Sold, inside the same transaction that saves the production or sale.
  - Completing an online order deducts the ordered eggs in the same database transaction that creates the sale, which raises Sold and lowers Available.
  - The figures are for that record's date, not all-time totals; the dashboard has the all-time totals.
- **Evidence:** Inventory page → "Latest inventory records"; `supabase/initial_schema_reviewed.sql:83-108`; `farm-routes.js` `stock()`.

**Objective 7 follow-up: "So is EggTrack a MongoDB system or not?"**

> "The database we proposed in this paper is implemented in MongoDB. That's `eggtrack_db`, which we can open right now. When we turned the design into a working app with real orders and stock, we chose PostgreSQL for the live data because it enforces relationships and transactions. We kept the two separate on purpose, and our paper's architecture section says so."

Short version to memorize: "EggTrack implements the proposed six-entity NoSQL database in MongoDB (eggtrack_db: employees, customers, productions, inventories, sales, expenses) for the ITCC 33 requirements. The operational web application separately uses PostgreSQL for live farm transactions, inventory updates, employee management and online ordering. The two databases are not synchronized."

Don't say MongoDB runs the live system, stores live orders or is the source of truth, and don't say the two are synchronized.
