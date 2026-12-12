# Private Postman sign in

This separate helper obtains a Supabase access token without the website's copy button. It creates no farm records.

1. Before recording, choose **Import** and import the updated version of `docs/EggTrack_Postman_SignIn.postman_collection.json` into Postman.
2. Select **EggTrack Final Local** in the environment selector. If it has never been imported, import `EggTrack_Final_Local.postman_environment.json` first. Preserve `baseUrl` and `accessToken`.
3. Add these **local, unshared** values privately: `supabaseUrl` (HTTPS project URL, no trailing slash), `supabasePublishableKey` (public client key), `signInEmail`, and `signInPassword`. Mark email/password/token as secret. Use the existing project and account. Never use a service-role key.
4. Close the Postman Console. Send **Sign in privately with Supabase**. Each attempt clears the previous local access token before sending. It uses POST `/auth/v1/token?grant_type=password`, with the publishable key in `apikey` and JSON email/password, matching the installed official Supabase SDK's password sign-in flow.
5. A successful test saves `accessToken` into the active environment automatically and clears the helper's password variable. The request/response history can still contain sensitive data; keep the helper, response Body, console and environment editor off camera and do not export or share them. The helper's Visualize view contains only a generic confirmation.
6. Send **Verify signed-in employee (read only)**. Expect 200 and your active employee. Return to the final API collection and send **00 GET Verified Employee**, then **01 GET Egg Sizes**. Its requests continue using `Bearer {{accessToken}}`.

Do not send the final collection's POST or PATCH requests as automated live QA without explicit permission: they create or change persistent expenses. Read-only checks can use request 00, request 01 and existing record GETs. The password helper and employee verification do not change farm data.

On an expired token, repeat the helper with a privately entered password. For an incorrect-password response, check the account privately. For 403 from employee verification, ask the administrator to check the existing employee link and active status; do not weaken permissions.

References: [Supabase password authentication](https://supabase.com/docs/guides/auth/passwords), [official JavaScript password sign-in](https://supabase.com/docs/reference/javascript/auth-signinwithpassword).

Newman exercised the helper with a local sign-in fixture and reused the saved token in the final collection. Confirm real-account sign-in privately. A successful **00 GET Verified Employee** returns HTTP 200 with your linked active employee. Keep using the existing website token button if you need it until that check passes.
