import pg from 'pg';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

export function poolOptions(env, root) {
  if (!env.DATABASE_URL?.trim()) return null;
  if (env.NODE_TLS_REJECT_UNAUTHORIZED === '0') throw new Error('TLS verification must remain enabled.');
  let url;
  try { url = new URL(env.DATABASE_URL); } catch { throw new Error('DATABASE_URL must be a valid PostgreSQL URI.'); }
  if (!['postgres:', 'postgresql:'].includes(url.protocol) || !url.hostname || !url.username || !url.password || url.hash)
    throw new Error('DATABASE_URL must include a PostgreSQL host, user, password and database.');
  if ([...url.searchParams.keys()].some(key => key !== 'sslmode') ||
      (url.searchParams.has('sslmode') && !['require', 'verify-ca', 'verify-full'].includes(url.searchParams.get('sslmode'))))
    throw new Error('DATABASE_URL options are unsupported. Use the Session pooler URI; TLS verification is enforced by the backend.');
  let user, password, database;
  try {
    user = decodeURIComponent(url.username);
    password = decodeURIComponent(url.password);
    database = decodeURIComponent(url.pathname.slice(1));
  } catch { throw new Error('DATABASE_URL contains invalid URL encoding.'); }
  if (!database || database.includes('/')) throw new Error('DATABASE_URL must name one database.');
  const port = Number(url.port || 5432);
  if (port !== 5432) throw new Error('Use the Session pooler connection on port 5432.');
  const ssl = { rejectUnauthorized: false };
  if (env.DATABASE_CA_CERT?.trim()) {
    try {
      ssl.ca = readFileSync(resolve(root, env.DATABASE_CA_CERT), 'utf8');
      ssl.rejectUnauthorized = true;
    }
    catch { throw new Error('DATABASE_CA_CERT could not be read. Check the certificate file path.'); }
  }
  // Explicit fields keep URI options from overriding certificate verification.
  return {
    host: url.hostname, port, user, password, database, ssl,
    max: 3, idleTimeoutMillis: 10000, connectionTimeoutMillis: 10000,
    statement_timeout: 10000, query_timeout: 12000,
    application_name: 'eggtrack-backend',
  };
}

export async function inTransaction(pool, readOnly, work) {
  const client = await pool.connect();
  let discard = false;
  try {
    await client.query(readOnly ? 'BEGIN READ ONLY' : 'BEGIN READ WRITE');
    const result = await work(client);
    await client.query('COMMIT');
    return result;
  } catch (error) {
    try { await client.query('ROLLBACK'); }
    catch { discard = true; }
    throw error;
  } finally {
    client.release(discard);
  }
}

export function readQuery(pool, text, values) {
  return inTransaction(pool, true, client => client.query(text, values));
}

export function createDatabase(env, root, Pool = pg.Pool) {
  const options = poolOptions(env, root);
  const pool = options ? new Pool(options) : null;
  // Idle connection errors must be handled without logging credentials or raw driver details.
  pool?.on('error', () => console.error('An idle database connection failed; the pool will reconnect when needed.'));
  return {
    configured: Boolean(pool),
    async query(text, values = []) {
      if (!pool) { const error = new Error('Database configuration is missing.'); error.code = 'DATABASE_NOT_CONFIGURED'; throw error; }
      return readQuery(pool, text, values);
    },
    async close() { await pool?.end(); },
  };
}

export function safeDatabaseError(error) {
  const errors = {
    DATABASE_NOT_CONFIGURED: ['DATABASE_NOT_CONFIGURED', 'Set DATABASE_URL in the repository root .env file.'],
    '42P01': ['SCHEMA_NOT_READY', 'The required database table is missing. Review the initial schema installation.'],
    '42703': ['SCHEMA_MISMATCH', 'The database columns do not match the reviewed schema.'],
    '42501': ['DATABASE_ACCESS_DENIED', 'The configured database role cannot read egg sizes. Review its permissions; do not disable RLS.'],
    '28P01': ['DATABASE_AUTH_FAILED', 'Database sign-in failed. Check the connection settings privately.'],
    '28000': ['DATABASE_AUTH_FAILED', 'Database sign-in failed. Check the connection settings privately.'],
    CERT_HAS_EXPIRED: ['DATABASE_TLS_ERROR', 'Database certificate verification failed. Check the trusted CA certificate.'],
    DEPTH_ZERO_SELF_SIGNED_CERT: ['DATABASE_TLS_ERROR', 'Database certificate verification failed. Check the trusted CA certificate.'],
    SELF_SIGNED_CERT_IN_CHAIN: ['DATABASE_TLS_ERROR', 'Database certificate verification failed. Check the trusted CA certificate.'],
    UNABLE_TO_VERIFY_LEAF_SIGNATURE: ['DATABASE_TLS_ERROR', 'Database certificate verification failed. Check the trusted CA certificate.'],
    UNABLE_TO_GET_ISSUER_CERT_LOCALLY: ['DATABASE_TLS_ERROR', 'Database certificate verification failed. Check the trusted CA certificate.'],
    ERR_TLS_CERT_ALTNAME_INVALID: ['DATABASE_TLS_ERROR', 'Database certificate hostname verification failed. Check the connection settings.'],
  };
  const [code, message] = errors[error?.code] || ['DATABASE_UNAVAILABLE', 'The database could not complete the request. Try again or check the connection settings.'];
  return { code, message };
}