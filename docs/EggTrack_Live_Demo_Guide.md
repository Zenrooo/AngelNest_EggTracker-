# EggTrack: Live Demo Guide (ITCC 33 defense)

Target length: **12–14 minutes**. A **7-minute** version is in section 3.

**Important:** EggTrack connects to the **live** Supabase project. Placing, confirming and completing an order, recording production, and adding an expense all create **real, permanent records**. The UI cannot delete sales or production; same-day deletion is Manager-only via the API. Steps that write data are marked **WRITE**. Decide as a group beforehand which ones you will actually perform. Every step has a no-write fallback.

---

## 1. The day before and one hour before

| Check | How | Expected |
|---|---|---|
| Supabase project awake | Open the Supabase dashboard | Project status active (free projects pause when idle) |
| MongoDB running | Windows Services → **MongoDB** | Running (verified 14 Dec: port 27017 reachable) |
| Backend config | Root `.env` contains `MONGODB_ENABLED=true`, `MONGODB_URI=mongodb://127.0.0.1:27017`, `MONGODB_DB_NAME=eggtrack_db` | Present. **Never show `.env` on screen.** |
| Start the app | Terminal 1: `npm.cmd start --prefix backend`. Terminal 2: `npm.cmd run dev --prefix frontend` | Open `http://127.0.0.1:5173` |
| Accounts ready | One Farm Manager account, one **already-confirmed** customer test account, optionally an Accountant | Don't sign up live: built-in Supabase email only reaches project team members |
| Separate sessions | Window A (normal): staff. Window B (InPrivate/Incognito): customer | Sessions are per tab, so both can be signed in at once |
| Stock for the order demo | Dashboard → Available eggs; Inventory page | At least 1 full tray of one size. If not, decide whether to record production (WRITE). |
| MongoDB clean start | Compass shell: `use eggtrack_db` then `db.customers.countDocuments()` | `10`. `db.customers.find({ Customer_ID: /DEMO/ })` returns nothing. |
| Screen hygiene | Close email, chat and Supabase Auth user lists | No personal emails or keys on screen |

Write down the dashboard's **Available eggs**, **Eggs sold** and **Sales revenue** before you start. Also write down the **Inventory → Latest inventory records** row (Date, Starting stock, Produced, Sold, Available stock) for the size you will order. You will compare them after completing the order.

---

## 2. Full demonstration (12–14 min)

### Step 1: Introduction (≈1 min)
- **Page:** title slide or `http://127.0.0.1:5173/`.
- **Say:** the one-minute introduction (Reviewer §A). Mention both databases up front, in these words: "EggTrack implements the proposed six-entity NoSQL database in MongoDB (eggtrack_db: employees, customers, productions, inventories, sales, expenses) for the ITCC 33 requirements. The operational web application separately uses PostgreSQL for live farm transactions, inventory updates, employee management and online ordering. The two databases are not synchronized."
- **Objective:** context.

### Step 2: Public egg catalog (≈1 min)
- **Page:** `/` (AngelNest Eggs store). No login.
- **Click:** "See Prices", or scroll to the catalog.
- **Expect:** four sizes with prices and trays available. Badges like "Sold out" or "Only 1 tray left".
- **Objectives:** 3 (available stock), 5 (unit prices).
- **Say:** "This reads the latest inventory directly. Customers can only order whole trays of 30 eggs."
- **Failure:** "Loading egg prices…" never finishes or shows an error, usually because the backend is down or there's no internet.
- **Fallback:** restart the backend; otherwise show the screenshot.

### Step 3: Customer account and order (≈2 min), WRITE (Pending order only, no stock change)
- **Page:** Window B → `/customer.html` → sign in with the test customer → **My account** (`/customer-portal`).
- **Click:** "Order eggs" → choose a size → "Trays to order" = 1 → **Place order**.
- **Expect:** the order appears as **Pending**, and the Overview's Pending count goes up by 1.
- **Objectives:** 4 (customer linked to an account), 5 (order request).
- **Say:** "The customer's login is linked to one customer record. The order is Pending: no stock has moved and it isn't revenue yet."
- **Failure:** "does not have enough stock" → **use it**: explain the stock check, and order a size that is available.
- **Fallback (no write):** show an existing order under **Orders** / **Purchase History**.

### Step 4: Staff sign-in and roles (≈1 min)
- **Page:** Window A → `/index.html` → sign in as Farm Manager.
- **Expect:** sidebar with Dashboard, Egg Production, Inventory, Sales, Expenses, Customers, Employees, Customer Orders, Reports, NoSQL Records.
- **Objective:** 1 (role-based access).
- **Say:** "The menu depends on the employee's position. An Accountant, for example, doesn't see Employees or NoSQL. The server enforces the same rules."
- **Optional:** sign in as the customer on the staff page → the message "This is a customer account. Use Customer sign in instead…" proves the separation.

### Step 5: Confirm and complete the order (≈2 min), WRITE (creates a real sale and deducts stock)
- **Page:** **Customer Orders**.
- **Click:** on the new order, **Confirm** (approve the dialog "Confirm order ORD-…?"). Then **Complete order** (dialog: "Complete order ORD-…? This records a … sale and deducts the eggs from inventory.").
- **Expect:**
  - After Confirm: status **Confirmed**. Dashboard numbers unchanged.
  - After Complete: status **Completed**, with a sale number `SAL-xxxxxx`.
- **Objective:** 5.
- **Say:**
  - "Confirm only accepts the order. Complete is one transaction: it creates the sale with the unit price and total, deducts 30 eggs and marks the order done. If any part fails, none of it is saved."
  - "If two of us press Complete at once, the second gets 'already Completed'."
- **Failure:** "Not enough … eggs in stock" → explain the rollback (nothing changed), then **Reject** or record production.
- **Fallback (no write):** open an order completed during rehearsal and show its sale number in Sales history.

### Step 6: Inventory (≈1.5 min)
- **Page:** **Inventory**. Scroll to the **"Latest inventory records"** panel (below "Stock by size" and "Stock detail").
- **Show, in this order:**
  1. **The table:** Date, Egg size, Starting stock, Produced, Sold, Available stock. One row per size (Small, Medium, Large, Extra Large). The line above it reads "Available Stock = Starting Stock + Produced − Sold".
  2. **One row's arithmetic:** pick a row and read it out with the numbers on screen: "Starting … plus Produced … minus Sold … equals Available …".
  3. **The matching card:** scroll up to that size in **Stock by size**. Its available eggs equal the row's Available stock. Full trays = Available ÷ 30 rounded down; loose eggs = the remainder. The **Stock detail** table shows the same split.
- **Objective:** 3.
- **Say:**
  - "Each row is the latest inventory record for that size. Produced and Sold are that day's quantities, not all-time totals; the dashboard has the totals."
  - "The database refuses any record where Available isn't Starting plus Produced minus Sold, or where stock would go negative."
  - "Completing an online order deducts the ordered eggs in the same database transaction that creates the sale, so Sold goes up and Available goes down together."
- **Order effect, LIVE WRITE (only if you completed the order in Step 5):** compare the row you wrote down before the demo. For that size, Sold is higher and Available is lower by the ordered eggs (30 per tray). If the size had no record for today before Step 5, the row now shows today's date, and its Starting stock equals the previous Available stock. The dashboard shows Available eggs −30, Eggs sold +30 and Sales revenue + the order total.
- **No-write fallback:** skip Step 5 and do points 1–3 only. Then explain the order effect using a sale completed during rehearsal, or the screenshot pair taken before and after the rehearsal order.
- **Failure:** the table shows "—" for a size → that size has no inventory record yet; say so and use another row.

### Step 7: Sales records (≈1 min)
- **Page:** **Sales** → Sales history.
- **Click:** search the customer's name or the sale number. Set Sale type = Online. Select **Invoice** on the row.
- **Expect:** "Showing X of Y sales" with a filtered total. Each row shows date, sale number, customer, type, egg size, trays, eggs, amount.
- **Objective:** 5.
- **Say:** "Every sale stores quantity, unit price and line total. Revenue only counts recorded sales, never pending orders."

### Step 8: Production records (≈1 min), optional WRITE
- **Page:** **Egg Production**.
- **Click:** set From/To dates to filter the history. (WRITE, optional: enter quantities and select **Save production record**.)
- **Expect:** a row per date with Small, Medium, Large, Extra Large and Total columns.
- **Objective:** 2.
- **Say:** "Production is recorded by date and size and adds to stock in the same transaction. Records are dated today; history can't be back-dated."

### Step 9: Employees and approval (≈1.5 min)
- **Page:** **Employees**.
- **Expect:** a table with Employee ID, Name, Position, Status and Login, plus the **Registration approvals** panel with its four-step instructions.
- **Objective:** 1.
- **Say:** "New staff sign up and verify their email, but get nothing until I pick their real employee record and approve. Their role comes from that record. Nobody can choose 'Farm Manager' for themselves."
- **Fallback:** show the approved request (Show requests → Approved), or a screenshot of the approval.

### Step 10: Expenses and financial summary (≈1 min)
- **Page:** **Expenses**, then **Dashboard**.
- **Click:** filter by category or dates and point at the total. (Optional: **Edit description**.)
- **Expect:** the filtered total. The dashboard **Financial summary** shows Sales revenue, Operating expenses and Net result.
- **Objective:** 6.
- **Say:** "Only the Farm Manager can delete an expense, and it asks first. Net result is revenue minus expenses across all dates."

### Step 11: MongoDB in the app (≈1.5 min), WRITE to MongoDB only (temporary document)
- **Page:** **NoSQL Records**. The header says "ITCC 33 MongoDB Database — Sample / Coursework Dataset".
- **Click:** see section 4A.
- **Objectives:** 7, 8.
- **Say:** "This is the MongoDB implementation from our paper. It's separate from the live data. The sixty original documents are read-only here, so a demo can't damage them."

### Step 12: MongoDB in Compass / shell (≈1.5 min)
- **Page:** MongoDB Compass → connect `mongodb://127.0.0.1:27017` → `eggtrack_db`.
- **Expect:** six collections (`customers`, `employees`, `expenses`, `inventories`, `productions`, `sales`) with 10 documents each. Each has a unique index on its business ID (Indexes tab).
- **Click:** open the **>_MONGOSH** panel at the bottom and run section 4B.
- **Objectives:** 7, 8.

### Step 13: Summary (≈1 min)
- **Say:** the closing statement (Reviewer §I), including the note on Objective 7.

---

## 3. Short version (≈7 min)

1. Introduction (45 s).
2. Store catalog (30 s).
3. Show an **existing** order in the customer account (45 s).
4. Customer Orders: complete a Confirmed order prepared in rehearsal, or show one already completed (1.5 min).
5. Dashboard: stock, eggs sold, financial summary; then Inventory → Latest inventory records, one row's arithmetic (1.5 min).
6. Employees + approval panel (45 s).
7. NoSQL Records: originals read-only, plus a one-document CRUD (1.5 min).
8. Summary (30 s).

---

## 4. MongoDB CRUD scripts

Rules:
- Use only `DEMO` IDs.
- Always filter by that exact ID.
- **Never** run `deleteMany({})`, `drop()`, or any update/delete with an empty filter.

### 4A. In EggTrack (NoSQL Records page, Farm Manager)

| Step | Click | Expected |
|---|---|---|
| Show originals are protected | Collection = `customers` → **View** on `CUS-0001` | "Read-only sample" badge and "Original sample records are preserved (read-only)." Fields are disabled; no Save or Delete buttons. |
| **Create** | **Add document** → `Customer_ID` = `CUS-DEMO-01`, `Customer_Name` = `Defense Demo Customer`, `Contact_No` = `09XX-XXX-9901` → **Create document** | Saved and shown in the list (11 documents) |
| **Read** | **Search business ID** → `DEMO` → **Search** → **View** | Only `CUS-DEMO-01` is listed and its fields show |
| **Update** | Change `Contact_No` to `09XX-XXX-9902` → **Save changes** | The new value is shown |
| Duplicate check (optional) | **Add document** with `Customer_ID` = `CUS-DEMO-01` again | Refused: "Business ID already exists." |
| **Delete** | Open `CUS-DEMO-01` → **Delete document** → OK in the dialog "Delete this coursework document?" | Gone. The list is back to 10. |

### 4B. In the MongoDB shell (Compass >_MONGOSH)

`mongosh` is not on this PC's PATH. Use Compass's built-in shell panel.

One disposable document only: `CUS-DEMO-02` cannot collide with the 60 originals (`CUS-0001` … `CUS-0010`, etc.). Collection and field names were checked with read-only queries on 14 Dec 2026: the collection is `customers` (lowercase) with fields `Customer_ID`, `Customer_Name`, `Contact_No` (all strings) and a unique index on `Customer_ID`. No DEMO documents existed at that time. These commands were **not** run by the auditor; run them yourselves in rehearsal.

```javascript
use eggtrack_db

// Before: 10 originals, no demo record
db.customers.countDocuments()                       // 10
db.customers.findOne({ Customer_ID: "CUS-DEMO-02" }) // null

// CREATE
db.customers.insertOne({
  Customer_ID: "CUS-DEMO-02",
  Customer_Name: "Shell Demo Customer",
  Contact_No: "09XX-XXX-9903"
})
// → { acknowledged: true, insertedId: ObjectId("...") }

// READ
db.customers.findOne({ Customer_ID: "CUS-DEMO-02" })
db.customers.find({}, { _id: 0, Customer_ID: 1, Customer_Name: 1 }).sort({ Customer_ID: 1 })

// UPDATE
db.customers.updateOne(
  { Customer_ID: "CUS-DEMO-02" },
  { $set: { Contact_No: "09XX-XXX-9904" } }
)
// → matchedCount: 1, modifiedCount: 1
db.customers.findOne({ Customer_ID: "CUS-DEMO-02" })

// Optional: unique index blocks a duplicate business ID
db.customers.insertOne({ Customer_ID: "CUS-DEMO-02", Customer_Name: "Duplicate", Contact_No: "09XX-XXX-9905" })
// → E11000 duplicate key error (nothing inserted)

// DELETE
db.customers.deleteOne({ Customer_ID: "CUS-DEMO-02" })
// → deletedCount: 1
// CONFIRM IT IS GONE
db.customers.findOne({ Customer_ID: "CUS-DEMO-02" })        // null
db.customers.countDocuments({ Customer_ID: /DEMO/ })        // 0

// After: back to the 10 originals
db.customers.countDocuments()                               // 10
```

Optional second example, showing Date and number types in another collection:

```javascript
db.productions.insertOne({ Production_ID: "PRO-DEMO-01", Production_Date: ISODate("2026-12-15"), Size_ID: "M", Quantity: 60, Employee_ID: "EMP-0002" })
db.productions.findOne({ Production_ID: "PRO-DEMO-01" })
db.productions.updateOne({ Production_ID: "PRO-DEMO-01" }, { $set: { Quantity: 90 } })
db.productions.deleteOne({ Production_ID: "PRO-DEMO-01" })
db.productions.countDocuments()   // 10
```

### 4C. Cleanup check (after rehearsal and after the defense)

```javascript
use eggtrack_db
["employees","customers","productions","inventories","sales","expenses"].forEach(c =>
  print(c, db[c].countDocuments(), db[c].countDocuments({ _eggtrack_coursework_created: true })))
// Expected: each "10 0"
db.customers.find({ Customer_ID: /DEMO/ })   // nothing
```

If a demo document remains, delete **only** that ID:
- From the app: use **Delete document**.
- From the shell: `db.customers.deleteOne({ Customer_ID: "CUS-DEMO-01" })`.

Documents created in the shell don't carry the app's marker, so the app shows them read-only. Delete those in the shell.

---

## 5. Backup options

| Problem | Backup |
|---|---|
| No internet, or Supabase down | Play a pre-recorded 3–4 min screen capture of steps 3–6. MongoDB (steps 11–12) still works offline. |
| Backend won't start | Check `.env` and the port. Fall back to the recording and screenshots. |
| MongoDB "unavailable" on the NoSQL page | Start the **MongoDB** service, then refresh (no app restart needed). Otherwise show Compass, or slides 13–16 (`CUS-0011` CRUD). |
| Sign-up or confirmation email doesn't arrive | Don't sign up live. Use the pre-confirmed accounts. |
| Not enough stock for the order | Show the error as proof of the stock rule, then **Reject**. |
| A panelist asks to see starting / produced / sold | Inventory page → **Latest inventory records**. For older days: Supabase → Table Editor → `inventory` (view only). MongoDB equivalent: NoSQL page → `inventories`. |

---

## 6. Screenshot checklist (save in a dedicated folder)

- [ ] Store catalog with prices and availability badges
- [ ] Customer **My account**: Pending / Confirmed / Completed counts
- [ ] Customer Orders: the same order at **Pending → Confirmed → Completed** (sale number visible)
- [ ] Dashboard **before and after** completion (Available eggs, Eggs sold, Sales revenue)
- [ ] Inventory page (per size: available, full trays, loose eggs)
- [ ] Inventory → **Latest inventory records** table, before and after the rehearsal order (Starting, Produced, Sold, Available per size)
- [ ] Sales history with a filter applied + an invoice
- [ ] Egg Production history with a date filter
- [ ] Employees list + an **approved** registration showing its linked employee record
- [ ] Accountant's restricted sidebar; the customer-account message on the staff sign-in page
- [ ] Expenses with a filter total; Dashboard financial summary
- [ ] NoSQL page: connected status, an original record locked, and each CRUD step on `CUS-DEMO-01`
- [ ] Compass: `eggtrack_db` with six collections × 10 documents; one Indexes tab
- [ ] Shell CRUD outputs (`acknowledged`, `matchedCount`, `deletedCount`, final `countDocuments()` = 10)

Hide personal emails, Supabase keys and `.env` contents in every capture.
