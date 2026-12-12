> Legacy session-only practice guide. For the authenticated persistent application, use [the final setup and recording guide](EggTrack-final-implementation.md) and [the revised API contract](EggTrack_Final_API_Design.md). Do not use the practice-token startup steps for the final application.

# EggTrack API • ITCC 14 recording guide

## 1. Current API status

Verified in the VS Code checkout on 1 December 2026. `npm run defense` starts the local practice server. `npm start` starts the ordinary server with the first two routes below. All URLs use `http://127.0.0.1:3000` unless you select another port.

| Method | Route | Purpose | Parameters | JSON body | Authorization | Success | Expected handler errors | PostgreSQL | Tested |
|---|---|---|---|---|---|---:|---|---|---|
| GET | `/api/health` | Check Express liveness | None | None | None | 200 | No route-specific errors | No | Verified |
| GET | `/api/egg-sizes` | List sizes and unit prices | None | None | None | 200 | 503 database/configuration failure | SELECT from public.egg_size | Verified |
| POST | `/api/expenses` | Create one practice expense | None | expense_date, category_id, expense_desc, amount | Local practice operator bearer | 201 + Location | 400 invalid input/reference/JSON, 401 token, 413 size, 415 media type, 503 database | INSERT into pg_temp.expense | Verified |
| GET | `/api/expenses/:id` | Retrieve one practice expense | id, e.g. EXP-123456 | None | Same bearer | 200 | 400 ID format, 401 token, 404 unknown ID, 503 database | SELECT by primary key | Verified |
| PATCH | `/api/expenses/:id` | Correct its description | id | expense_desc | Same bearer | 200 | 400 invalid ID/body/JSON, 401 token, 404 unknown ID, 413 size, 415 media type, 503 database | UPDATE by primary key | Verified |

All five listed routes were exercised over HTTP. Production, packing, inventory adjustments, sale writes, full expense replacement and deletion have no Express route in this checkout. The browser UI has separate local workflows.

## 2. How the API works

The API is the agreement between a client and EggTrack. An endpoint combines an HTTP method and a path. A request carries that method, the URL, headers (such as the content type and operator token), and sometimes a body. The response carries a status, headers, and usually JSON. JSON represents named fields, arrays and values. In `{"amount":"125.50"}`, the key is `amount` and its value is a decimal string.

GET reads a resource. POST creates an expense under the expense collection. PATCH changes one supplied field. PUT would replace the editable representation of an expense, and DELETE would remove it. In this implementation the correction uses PATCH. HTTP 200 means the request succeeded, 201 means a resource was created, 400 means input needs correction, 401 means the caller needs valid credentials, 404 means a route or record could not be found, and 503 means the service cannot complete a database operation.

Postman sends HTTP to Express on your computer. The egg-size handler in `backend/src/app.js` calls `database.query` with the following SQL. The `pg` client in `backend/src/database.js` uses the root configuration and verified TLS to reach Supabase PostgreSQL. Express wraps the resulting rows in `eggSizes` and sends JSON back. Show the SELECT followed by its result to explain the data source. The health response alone only proves that Express is running.

```sql
SELECT size_id, size_name, unit_price FROM public.egg_size ORDER BY size_id
```

Actual body from the egg-size request:

```json
{"eggSizes":[{"size_id":"SZ01","size_name":"Small","unit_price":"6.00"},{"size_id":"SZ02","size_name":"Medium","unit_price":"7.00"},{"size_id":"SZ03","size_name":"Large","unit_price":"8.00"},{"size_id":"SZ04","size_name":"Extra Large","unit_price":"9.00"}]}
```

The frontend draws forms and totals and currently keeps its transactions in browser storage. The expense API validates incoming data and issues parameterized SQL. The practice workflow demonstrates Richardson Level 2 characteristics through addressable resources, meaningful HTTP methods and status codes. [Richardson Maturity Model](https://martinfowler.com/articles/richardsonMaturityModel.html)

## 3. Set up Postman

1. Start the practice API using section 6. Generating the token copies it to your clipboard. Do that before recording.
2. Open Postman Desktop from the Windows Start menu. Open a workspace, click **Import** (or **Use resources or import → Import**), and select `docs/EggTrack_API_Collection.postman_collection.json`. **EggTrack API** will appear under Collections. [Postman import instructions](https://learning.postman.com/docs/getting-started/importing-and-exporting/importing-data/)
3. Open the environment selector at the upper right, choose **+** or **Create environment**, and name it **EggTrack Local**. Set `baseUrl` to `http://127.0.0.1:3000` with no trailing slash. Add `demoToken`, mark it **Secure** (called **Secret** in some versions), and paste the clipboard into its **local** value. Select **EggTrack Local** as the active environment. Close its editor. The collection sets `expenseId` automatically after a successful POST. [Postman environments](https://learning.postman.com/docs/use/send-requests/variables/managing-environments/)
4. Open **01 Read egg sizes** and click **Send**. In the lower response pane open **Body** and the formatted JSON view. Point to the HTTP status and elapsed time above the response body. **Test Results** shows the collection assertions.
5. To build one manually, choose **Collections → + → Blank collection** and name it **EggTrack API** if you are starting from scratch. Add an HTTP request, choose **GET**, type `{{baseUrl}}/api/egg-sizes`, choose **Save**, select that collection, then **Send**.
6. For a manual write, add a new request, set **POST**, and enter `{{baseUrl}}/api/expenses`. Under **Authorization** select **Bearer Token** and enter `{{demoToken}}`. Under **Body → raw → JSON** paste the create body in section 4. Save and send. JSON mode sets `Content-Type: application/json`. The Authorization field takes the token variable alone.
7. The imported collection saves the returned ID for you. For a manually built request, copy `expense.expense_id` from the 201 response into an environment variable named `expenseId`. Use `{{baseUrl}}/api/expenses/{{expenseId}}` for both GET and PATCH. GET uses no body. Save each request with a name that describes the action.

## 4. Record the six requests

Start a single continuous recording with the webcam in a bottom corner. Keep the response status, URL, method and response JSON visible. Keep environment values and the clipboard off camera. Click one request at a time, in order. Each expense request in 02–06 sends `Authorization: Bearer {{demoToken}}`. POST and PATCH additionally send `Content-Type: application/json`. Both GETs in 03 and 05 have an empty body.

| Click | Method and exact URL | Body | Rehearsal status / time | Point to | If it fails |
|---|---|---|---|---|---|
| 01 Read egg sizes | GET `{{baseUrl}}/api/egg-sizes` | None | 200 / 403 ms | Four sizes, SZ03 Large, unit_price 8.00 | If 503, run the database verifier in section 6. |
| 02 Create a supplies expense | POST `{{baseUrl}}/api/expenses` | Create body below | 201 / 76 ms | expense_id, amount, Location header | For 401 check the active local token. For 404 start the defense server. |
| 03 Read the new expense | GET `{{baseUrl}}/api/expenses/{{expenseId}}` | None | 200 / 53 ms | Same ID, original description, 125.50 | If the ID is blank or stale, resend 02 in this environment. |
| 04 Correct the description | PATCH `{{baseUrl}}/api/expenses/{{expenseId}}` | Correction below | 200 / 53 ms | New description on the same ID | For 400 send just expense_desc. For 415 select raw JSON. |
| 05 Confirm the correction | GET `{{baseUrl}}/api/expenses/{{expenseId}}` | None | 200 / 53 ms | Updated description and original amount from a fresh read | Stay on the same port and send 04 before 05. |
| 06 Reject a negative expense | POST `{{baseUrl}}/api/expenses` | Invalid body below | 400 / 3 ms | error.code and message about a positive amount | If 201, check the request name and the minus sign. |

**02 · Create**

```json
{
  "expense_date": "2026-12-01",
  "category_id": "CT02",
  "expense_desc": "Paper receipts for egg deliveries",
  "amount": "125.50"
}
```

**04 · Correct**

```json
{"expense_desc":"Receipt books for egg deliveries"}
```

**06 · Reject**

```json
{
  "expense_date": "2026-12-01",
  "category_id": "CT02",
  "expense_desc": "Paper receipts for egg deliveries",
  "amount": "-1.00"
}
```

The actual 201 body during rehearsal was:

```json
{"expense":{"expense_id":"EXP-549624","expense_date":"2026-12-01","category_id":"CT02","expense_desc":"Paper receipts for egg deliveries","amount":"125.50","employee_id":"EMP-0001"}}
```

The server assigns the ID and the synthetic employee. Your ID will differ. `CT02` is Supplies. The PATCH and second GET both returned `Receipt books for egg deliveries` for that same ID. Request 06 returned:

```json
{"error":{"code":"INVALID_EXPENSE","message":"Amount must be positive, at most 9999999.99, with up to two decimal places."}}
```

Optional checks **07 Check API health** and **08 Verify token is required** returned 200 and 401, both in 3 ms. All eight requests passed their 16 assertions in Postman's Newman collection runner using a separate loopback port. Times are from one run. The four egg sizes were independently confirmed on port 3000.

## 5. Presenter cues

The person sharing their screen can trace the changing record by marking its ID with the pointer on requests 02–05. Pause on the HTTP status after each Send. Personal speaking notes are kept outside the team repository.

## 6. Windows PowerShell commands

Open a VS Code integrated PowerShell terminal at the repository. To open this checkout from another terminal:

```powershell
Set-Location -LiteralPath 'C:\Users\Zenro\CSSC21\AngelNest_EggTracker-'
code .
```

Run the checks from the repository root:

```powershell
npm.cmd run verify:database --prefix backend
npm.cmd test --prefix backend
npm.cmd test --prefix frontend
npm.cmd run build --prefix frontend
```

**Terminal 1 for the recording.** If the ordinary backend is already using 3000, press Ctrl+C in its own terminal first. Then run:

```powershell
Set-Location -LiteralPath 'C:\Users\Zenro\CSSC21\AngelNest_EggTracker-'
$env:PORT = '3000'
$env:EGGTRACK_DEMO_TOKEN = [guid]::NewGuid().ToString('N')
Set-Clipboard -Value $env:EGGTRACK_DEMO_TOKEN
npm.cmd run defense --prefix backend
```

Keep this terminal open. Wait for `EggTrack practice API listening`. If you wish to keep the existing backend running on 3000, set `$env:PORT = '3001'` in the new practice terminal before starting and change Postman’s local `baseUrl` to `http://127.0.0.1:3001`. Both values must use the same port. Once you have pasted the token into Postman, you can clear the clipboard using `Set-Clipboard -Value ' '` in another terminal.

**Terminal 2 for the frontend**, if needed:

```powershell
Set-Location -LiteralPath 'C:\Users\Zenro\CSSC21\AngelNest_EggTracker-'
npm.cmd run dev --prefix frontend
```

Open the Local URL that Vite prints. The Postman recording itself needs only Terminal 1. For the ordinary read-only API on its own, run `npm.cmd start --prefix backend` from the project root. To stop a foreground server, press Ctrl+C in its terminal. After a code or root configuration change, stop and repeat the appropriate startup command. With the same PowerShell window, `npm.cmd run defense --prefix backend` reuses its current token. A fresh terminal needs the token setup again. After a practice restart, send 02 again for a new ID.

## 7. Troubleshooting and remaining scope

| Symptom | Action |
|---|---|
| Connection refused or request never reaches Express | Check Terminal 1 for the listening message and match the port to baseUrl. Use the desktop app for localhost. Check `GET /api/health`. |
| “Port is in use” | Stop the old server in its own terminal or use the 3001 option above. |
| `Cannot POST /api/expenses` / HTML 404 | The ordinary read-only server is answering. Start `npm.cmd run defense --prefix backend` and select its port. |
| `401 UNAUTHORIZED` | Select EggTrack Local, confirm bearer auth is `{{demoToken}}`, and use the token from the PowerShell process that started this server. Recopy it privately if needed. |
| `400 INVALID_ID` or `404 EXPENSE_NOT_FOUND` | Select the same environment and resend 02. An old session's record cannot be fetched after restart. |
| `400 INVALID_JSON`, `INVALID_EXPENSE` or `415` | Use Body → raw → JSON. Check quotes, positive amount with up to two decimal places, real date, known category, and the request’s supported fields. |
| `503`, certificate error or practice startup failure | Run `npm.cmd run verify:database --prefix backend`. Confirm the root configuration uses the Session pooler on 5432 and `DATABASE_CA_CERT=backend/certs/prod-ca-2021.crt`. If only practice startup fails, the configured database role needs the ability to create temporary tables and read the three source table definitions and reference categories. |
| npm reports missing package.json | Start from the exact repository path in section 6. |

Verified 10 backend tests, 10 frontend tests and a production frontend build. The database verifier found all ten expected public tables with RLS enabled. A separate live check confirmed that two simultaneous database sessions could not see each other’s practice expenses and that a fresh session had no previous expense. An invalid category also triggered a PostgreSQL foreign-key rejection.

The local bearer authorizes one synthetic operator. Production multi-user authorization and durable farm expense writes are future work. The presenter's records are committed inside temporary PostgreSQL tables per database session. A session close clears them. Inventory writes need an agreement on sale units and an atomic stock update. For example, 95 loose Large eggs pack into 3 Large trays with 5 eggs left. Selling 2 leaves 1 tray. The current Express routes do not perform that workflow.
