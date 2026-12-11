import { loadEnvironment, projectRoot } from '../src/env.js';
import { createDatabase, safeDatabaseError } from '../src/database.js';
import { createApp } from '../src/app.js';

let database, server;
try {
  database = createDatabase(loadEnvironment(), projectRoot);
  if (!database.configured) {
    console.log('NOT VERIFIED: DATABASE_URL is missing from the root .env/environment. No live query was attempted.');
    process.exitCode = 2;
  } else {
    // Catalog SELECT only: presence is evidence of objects, not proof a particular script was run.
    const tables = ['employee', 'egg_size', 'production', 'production_detail', 'inventory', 'customer', 'sale', 'sale_detail', 'expense_category', 'expense'];
    const { rows } = await database.query(
      `SELECT t.name, c.oid IS NOT NULL AS present, c.relrowsecurity AS rls_enabled
       FROM unnest($1::text[]) AS t(name)
       LEFT JOIN pg_class c ON c.oid = to_regclass('public.' || t.name)
       ORDER BY t.name`, [tables]);
    console.log('Live schema inspection:', JSON.stringify(rows));
    server = createApp(database).listen(0, '127.0.0.1');
    await new Promise(resolve => server.once('listening', resolve));
    const response = await fetch(`http://127.0.0.1:${server.address().port}/api/egg-sizes`);
    const body = await response.json();
    console.log('GET /api/egg-sizes:', response.status, JSON.stringify(body));
    if (!response.ok || rows.some(row => !row.present || !row.rls_enabled)) process.exitCode = 1;
    if (response.ok) console.log(`Real PostgreSQL SELECT succeeded: ${body.eggSizes.length} egg-size rows. No database data, schema or policies were changed.`);
  }
} catch (error) {
  console.error('Database verification failed:', JSON.stringify(safeDatabaseError(error)));
  process.exitCode = 1;
} finally {
  if (server) await new Promise(resolve => server.close(resolve));
  await database?.close();
}
