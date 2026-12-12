# EggTrack frontend

The Vite application uses HTML, CSS and JavaScript. Supabase Auth handles password sign-in and session refresh. The browser sends the access token to Express through the same-origin `/api` proxy. The employee returned by `GET /api/users/me` determines which workflows appear.

## Run and test

Follow the [root setup](../README.md#local-setup) for Node.js, backend configuration and the linked employee account. Configure `VITE_SUPABASE_URL` and `VITE_SUPABASE_PUBLISHABLE_KEY` in the ignored `frontend/.env.local`. The existing `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` aliases are also supported. Restart Vite or rebuild after changing either setting.

From the root, start the backend and frontend in separate terminals:

```powershell
npm.cmd start --prefix backend
npm.cmd run dev --prefix frontend
```

Open **http://127.0.0.1:5173**. The development and preview proxies point to the backend on port 3000. Use the existing employee's Supabase email and password. Role-restricted actions also require authorization on the server.

```powershell
npm.cmd test --prefix frontend
npm.cmd run build --prefix frontend
npm.cmd run preview --prefix frontend
```

Preview serves the built assets at the local URL Vite prints. The backend must be running for protected pages.

## Screens and files

- `src/main.js` renders the dashboard, production, inventory, sales and expenses. The sales history counts returned sales and flags a capped list. Expenses support inline description correction.
- `src/api.js` manages the Supabase client, bearer headers and API errors. `src/ui.js` handles field validation, peso formatting and accessible interface helpers.
- `src/style.css` handles responsive navigation, forms and scrollable tables.
- `test/ui.test.js` covers current UI helpers and API client behavior. `test/domain.test.js` covers historical domain and localStorage modules. Farm records displayed by the current website come from Express and PostgreSQL.

The inventory page displays full-tray equivalents and loose eggs. Employee account provisioning remains separate from employee record creation. The customer-order workflow is available after applying the customer portal migration. For the recorded API demonstration, follow the [private Postman sign-in steps](../docs/EggTrack_Postman_SignIn.md) and the [recording guide](../docs/EggTrack-final-implementation.md#postman-import-and-recording).

## Customer portal

Run the same Vite server and open **http://127.0.0.1:5173/customer.html**. Customers can register/sign in, browse current full-tray availability, submit orders and review order statuses. The staff dashboard remains at **http://127.0.0.1:5173/**. Apply the customer-order migration described in the root README before testing this portal.
