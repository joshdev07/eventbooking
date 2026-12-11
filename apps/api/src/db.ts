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
 * certificate, as a file path or as the PEM text itself (for hosts where an environment value is
 * easier than a file), and the server certificate is verified against it. Any sslmode in the URL
 * is then ignored, because pg would let the URL override this setting.
 * Without DATABASE_SSL_CA the URL is used as is (local Docker database, or `?sslmode=...`).
 */
export function pgConfig(connectionString: string, env: NodeJS.ProcessEnv = process.env): pg.ClientConfig {
  const caSetting = env.DATABASE_SSL_CA?.trim();
  if (!caSetting) return { connectionString };
  const url = new URL(connectionString);
  for (const key of ['sslmode', 'ssl', 'sslrootcert', 'sslcert', 'sslkey', 'uselibpqcompat']) url.searchParams.delete(key);
  return { connectionString: url.toString(), ssl: { ca: readCa(caSetting), rejectUnauthorized: true } };
}

const PEM_BEGIN = '-----BEGIN CERTIFICATE-----';
const PEM_END = '-----END CERTIFICATE-----';

/**
 * DATABASE_SSL_CA as PEM text or as a file path. Pasted PEM text can lose its line breaks
 * (single-line fields, literal "\n"), so each certificate is rebuilt with 64-character lines.
 */
export function readCa(setting: string): string {
  if (!setting.includes(PEM_BEGIN)) return readFileSync(setting, 'utf8');
  return setting
    .split(PEM_BEGIN)
    .slice(1)
    .map((part) => {
      const end = part.indexOf(PEM_END);
      if (end < 0) throw new Error('DATABASE_SSL_CA: certificate text has no END CERTIFICATE line');
      const body = part.slice(0, end).replace(/\\n|\s/g, '');
      return `${PEM_BEGIN}\n${body.match(/.{1,64}/g)?.join('\n') ?? ''}\n${PEM_END}\n`;
    })
    .join('');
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
