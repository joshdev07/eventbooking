import { readFileSync } from 'node:fs';
import pg from 'pg';

// Return DATE columns as plain 'YYYY-MM-DD' strings: event days are calendar dates in
// the event's timezone and must never be shifted through a JS Date.
pg.types.setTypeParser(pg.types.builtins.DATE, (value) => value);
// bigint (bigserial seq, counts) as number; values stay far below 2^53 here.
pg.types.setTypeParser(pg.types.builtins.INT8, (value) => Number(value));

export type Db = pg.Pool;
export type DbClient = pg.PoolClient;
export type Queryable = pg.Pool | pg.PoolClient;

/**
 * Connection settings for every pg client (API pool, migrations, CLI, tests).
 * Hosted Postgres (Supabase, Frankfurt) needs TLS: set DATABASE_SSL_CA to the provider's CA
 * certificate file and the server certificate is verified against it. Any sslmode in the URL is
 * then ignored, because pg would let the URL override this setting.
 * Without DATABASE_SSL_CA the URL is used as is (local Docker database, or `?sslmode=...`).
 */
export function pgConfig(connectionString: string, env: NodeJS.ProcessEnv = process.env): pg.ClientConfig {
  const caFile = env.DATABASE_SSL_CA?.trim();
  if (!caFile) return { connectionString };
  const url = new URL(connectionString);
  for (const key of ['sslmode', 'ssl', 'sslrootcert', 'sslcert', 'sslkey', 'uselibpqcompat']) url.searchParams.delete(key);
  return { connectionString: url.toString(), ssl: { ca: readFileSync(caFile, 'utf8'), rejectUnauthorized: true } };
}

export function createPool(connectionString: string): Db {
  return new pg.Pool({
    ...pgConfig(connectionString),
    max: 10,
    idleTimeoutMillis: 30_000,
    connectionTimeoutMillis: 5_000,
    application_name: 'event-pass-api',
  });
}

/** Run fn inside a transaction; rolls back on error. */
export async function withTransaction<T>(db: Db, fn: (client: DbClient) => Promise<T>): Promise<T> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
