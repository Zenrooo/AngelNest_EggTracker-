# Phase 4A — MongoDB coursework integration

## Current status: implementation in progress

The optional NoSQL module connects directly to MongoDB through the official Node.js driver. PostgreSQL remains the operational source of truth, and no synchronization occurs. The page is labeled **ITCC 33 MongoDB Database — Sample / Coursework Dataset**. The existing sample documents are read-only in this interface to preserve them; newly created interface documents can be edited/deleted. Direct database access remains outside the app's control.

Read-only inspection on December 12, 2026 reached local `eggtrack_db`. Actual lowercase collection names and counts were: `employees` 10, `customers` 10, `productions` 10, `inventories` 10, `sales` 10, `expenses` 10. Each has a unique business-ID index. Counts can change; the application reads them from MongoDB rather than assuming these values. No existing sample record was edited or deleted during this work.

The ITCC 33 paper's dictionary differs from documents: Employee_Name is represented by Fname/Lname, Contact_Number by Contact_No, production Quantity_Produced by Quantity, and expense Category/Description by Category_Name/Expense_Desc. Collection labels in the paper are capitalized; MongoDB names are lowercase. Dates are BSON Date; inspected numeric values were BSON numbers. The application uses inspected field names; it does not automatically migrate the paper or data.

## Setup

Install/start MongoDB Community Server and install backend packages using `npm.cmd install --prefix backend`. Put `MONGODB_ENABLED=true`, `MONGODB_URI=mongodb://127.0.0.1:27017`, and `MONGODB_DB_NAME=eggtrack_db` in the ignored root `.env`; restart the backend. For Atlas use its private connection URI and configured database name in the same server-side variables, with network access, credentials and TLS configured privately. Never use a VITE variable for the MongoDB URI. Enable only an appropriately scoped MongoDB database user; never commit credentials. The optional service connects lazily, checks `ping`, limits its pool and returns unavailable when connection fails. PostgreSQL routes do not depend on MongoDB availability.

Run `npm.cmd start --prefix backend` and `npm.cmd run dev --prefix frontend` in separate terminals. Sign in using an existing active linked Farm Manager account. Open NoSQL Database, select a collection, search by business ID, browse a page or view a record. Add a new synthetic coursework record for demonstrating edit and confirmed deletion; do not alter the original samples. Existing records are deliberately not editable/deletable through this module.

## API and restrictions

All routes require existing Supabase authentication, an active linked employee and Farm Manager role. `GET /api/nosql/status`, `GET /api/nosql/collections`, `GET /api/nosql/collections/:collection/documents?page=1&limit=10&search=...`, and `GET /api/nosql/collections/:collection/documents/:id` read actual MongoDB data. `POST` to the documents endpoint creates a validated record. `PATCH` and `DELETE` with a single ObjectId operate only on records marked as created by this interface. Search is by literal business-ID substring. Pages are 1–1000; limit is 1–50. Unknown collections, unsupported fields, malformed ObjectIds and operator-shaped values are rejected. Creates require an existing full unique business-ID index and do not create indexes automatically. Duplicate keys return 409. Disabled status reports disconnected; connection failure returns unavailable/503.

The implemented validation checks expected field names, required create fields, text, date format, numeric values and immutable IDs. **It does not yet enforce the paper's cross-record references, inventory balance formula, sale totals, specific enumerations or decimal precision.** Treat the module as an isolated coursework dataset, not an authoritative accounting/inventory system. No claim is made that the current implementation completely validates the paper's data dictionary.

## Verification and limitations

The local real MongoDB connection and six collection counts were inspected read-only. An actual MongoDB integration test creates a uniquely named disposable database, tests manager access, input validation, duplicate ID, browsing, individual CRUD, preservation of preexisting records and the six collection routes, then drops only that temporary test database. No test writes to `eggtrack_db`.

Backend tests, frontend tests, production build and PostgreSQL customer/employee integration tests passed in this run; see final report for counts. A browser test exercised the built page with real disposable MongoDB, fake Supabase and isolated PostgreSQL: browse, create, edit, confirmed deletion, preservation of the original fixture, and desktop/tablet/mobile widths passed. Reconnect after a real server restart, all role combinations, outage isolation with live PostgreSQL and independently verified monetary/business constraints remain to be tested. Staging remains disabled and Atlas connectivity is unverified. Before class demonstration, capture screenshots of the connection status, all six collection counts, one original document, creation and editing of a synthetic record, the delete confirmation and the MongoDB Compass count. Do not capture credentials.
