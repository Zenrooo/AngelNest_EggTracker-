import { loadEnvironment, projectRoot } from './env.js';
import { finalDatabase, createFinalApp, supabaseAuth, supabaseAdmin } from './final-api.js';


const env = loadEnvironment();
const port = Number(env.PORT ?? 3000);
if (!Number.isInteger(port) || port < 1 || port > 65535) {
  console.error('PORT must be an integer from 1 to 65535.');
  process.exit(1);
}
let database, auth;
try { auth = supabaseAuth(env); database = finalDatabase(env, projectRoot); }
catch (error) { console.error(error.message); process.exit(1); }
// Bind locally; serve the frontend through the same-origin development proxy.
const server = createFinalApp(database, auth, supabaseAdmin(env)).listen(port, '127.0.0.1', () => {
  console.log(`EggTrack API running at http://127.0.0.1:${port}`);
});
server.on('error', async () => {
  console.error('The API could not start. Check whether PORT is already in use.');
  await database.close();
  process.exitCode = 1;
});
for (const signal of ['SIGINT', 'SIGTERM']) {
  process.once(signal, () => {
    server.close(async () => { await database.close(); process.exit(0); });
    setTimeout(() => process.exit(1), 5000).unref();
  });
}
