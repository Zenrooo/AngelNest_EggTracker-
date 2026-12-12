import { createApp } from '../src/app.js';
import { expenseRouter } from '../src/expense-routes.js';
import { openPracticeExpenses } from '../src/practice-expenses.js';
import { loadEnvironment, projectRoot } from '../src/env.js';
import { createDatabase, safeDatabaseError } from '../src/database.js';

const env = loadEnvironment();
const port = Number(env.PORT ?? 3000);
const token = env.EGGTRACK_DEMO_TOKEN ?? '';
if (!Number.isInteger(port) || port < 1 || port > 65535 || !/^[a-f0-9]{32,128}$/i.test(token)) {
  console.error('Use PORT 1–65535 and set EGGTRACK_DEMO_TOKEN to a random 32–128 character hex value.');
  process.exit(1);
}
let db, expenses, server;
async function close() {
  if (server?.listening) await new Promise(resolve => server.close(resolve));
  await Promise.allSettled([expenses?.close(), db?.close()]);
}
try {
  db = createDatabase(env, projectRoot);
  expenses = await openPracticeExpenses(env, projectRoot);
  const app = createApp(db);
  app.use('/api/expenses', expenseRouter(expenses, token));
  server = app.listen(port, '127.0.0.1');
  await new Promise((resolve, reject) => { server.once('listening', resolve); server.once('error', reject); });
  console.log(`EggTrack practice API listening at http://127.0.0.1:${port}. Expense records last for this database session.`);
  for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
    close().catch(() => { process.exitCode = 1; });
  });
} catch (error) {
  console.error(error.code === 'EADDRINUSE' ? 'Port is in use. Stop the prior API or choose another PORT.' :
    'Practice API startup failed: ' + safeDatabaseError(error).code);
  await close();
  process.exitCode = 1;
}
