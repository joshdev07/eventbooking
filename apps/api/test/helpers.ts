import pg from 'pg';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import { createPool, pgConfig, type Db } from '../src/db.js';
import { uuidv7 } from '../src/lib/ids.js';
import { newApiKey, sha256Hex } from '../src/lib/tokens.js';
import { migrate } from '../src/migrate.js';

export const TEST_DB = process.env.TEST_DATABASE_URL;

// The tests drop and recreate schema "public": never let them run against the working database.
if (TEST_DB && process.env.DATABASE_URL && TEST_DB === process.env.DATABASE_URL) {
  throw new Error('TEST_DATABASE_URL must point to a separate test database, not DATABASE_URL (the tests wipe it).');
}

export interface TestCtx {
  app: FastifyInstance;
  db: Db;
  adminKey: string;
  close: () => Promise<void>;
}

/**
 * Test-only: pause after every capacity sum query. On a fast local database the window between
 * "count booked places" and "insert" is so short that a missing lock almost never shows up; the
 * pause makes overlapping transactions certain, so the race tests really prove the locking.
 */
function slowDownCapacityChecks(db: Db, ms: number): void {
  const connect = db.connect.bind(db) as (...a: unknown[]) => Promise<import('pg').PoolClient>;
  // pool.query() calls connect(callback) internally: pass those through untouched. Only the
  // promise form (used by our transactions) gets the slowed client.
  (db as unknown as { connect: (...a: unknown[]) => unknown }).connect = (...args: unknown[]) => {
    if (args.length > 0) return connect(...args);
    return wrapped();
  };
  const wrapped = async () => {
    const client = await connect();
    if (!(client as { __slowed?: boolean }).__slowed) {
      const query = client.query.bind(client) as (...a: unknown[]) => Promise<unknown>;
      (client as unknown as { query: (...a: unknown[]) => Promise<unknown> }).query = async (...args: unknown[]) => {
        const result = await query(...args);
        if (typeof args[0] === 'string' && args[0].includes('sum(party_size)') && args[0].includes('guest_id <>')) {
          await new Promise((r) => setTimeout(r, ms));
        }
        return result;
      };
      (client as { __slowed?: boolean }).__slowed = true;
    }
    return client;
  };
}

/** Fresh schema, migrated, app with a real pool and an all-scopes admin key. */
export async function setupApp(env: Record<string, string> = {}, opts: { slowCapacityCheckMs?: number } = {}): Promise<TestCtx> {
  const admin = new pg.Client(pgConfig(TEST_DB!));
  await admin.connect();
  await admin.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');
  await admin.end();
  await migrate(TEST_DB!, () => undefined);

  const config = loadConfig({ NODE_ENV: 'test', DATABASE_URL: TEST_DB!, APP_ORIGIN: 'https://pass.example.org', APP_VERSION: 'test', ...env });
  const db = createPool(TEST_DB!);
  // Bigger pool so the parallel tests really run concurrently.
  (db.options as { max: number; connectionTimeoutMillis: number }).max = 30;
  (db.options as { connectionTimeoutMillis: number }).connectionTimeoutMillis = 60_000;
  if (opts.slowCapacityCheckMs) slowDownCapacityChecks(db, opts.slowCapacityCheckMs);
  const app = await buildApp({ config, db, logger: false });

  const adminKey = newApiKey();
  await db.query('INSERT INTO api_keys (id, name, key_hash, scopes) VALUES ($1, $2, $3, $4)', [
    uuidv7(), 'test admin', sha256Hex(adminKey),
    ['events:write', 'guests:read', 'guests:write', 'checkins:read', 'exports:read', 'links:read', 'purge:write'],
  ]);
  return {
    app, db, adminKey,
    close: async () => {
      await app.close();
      await db.end();
    },
  };
}

export function auth(key: string) {
  return { authorization: `Bearer ${key}` };
}

/** Event with two days via the admin API; returns ids. */
export async function createEvent(
  ctx: TestCtx,
  opts: { slug?: string; capacity?: number; companions_max?: number; privacy_version?: string } = {},
) {
  const slug = opts.slug ?? `ev-${Math.random().toString(36).slice(2, 8)}`;
  const res = await ctx.app.inject({
    method: 'POST', url: '/v1/admin/events', headers: auth(ctx.adminKey),
    payload: { slug, name: 'Open House Test', location_text: 'Hamburg', companions_max: opts.companions_max ?? 0, privacy_version: opts.privacy_version ?? '2026-12-01' },
  });
  if (res.statusCode !== 201) throw new Error(`create event failed: ${res.body}`);
  const eventId = res.json().id as string;
  const days: string[] = [];
  for (const day of ['2027-02-24', '2027-02-25']) {
    const d = await ctx.app.inject({
      method: 'PUT', url: `/v1/admin/events/${eventId}/days/${day}`, headers: auth(ctx.adminKey),
      payload: { capacity: opts.capacity ?? 200, label: day.endsWith('24') ? 'Day 1' : 'Day 2' },
    });
    if (d.statusCode !== 200) throw new Error(`create day failed: ${d.body}`);
    days.push(d.json().event_day_id);
  }
  return { eventId, slug, day1: days[0]!, day2: days[1]! };
}

export async function importJson(ctx: TestCtx, eventId: string, guests: unknown[], dryRun = false) {
  const res = await ctx.app.inject({
    method: 'POST', url: `/v1/admin/events/${eventId}/guests:import`, headers: auth(ctx.adminKey),
    payload: { dry_run: dryRun, guests },
  });
  if (res.statusCode !== 200) throw new Error(`import failed: ${res.body}`);
  return res.json();
}

export async function tokensOf(db: Db, eventId: string) {
  const { rows } = await db.query<{ email: string; invite_token: string; invite_code: string }>(
    'SELECT email::text AS email, invite_token, invite_code FROM guests WHERE event_id = $1 ORDER BY email', [eventId]);
  return rows;
}

export function registrationBody(event_day_id: string, party_size = 1, accepted = true) {
  return { event_day_id, party_size, profile: {}, consent: { accepted, privacy_version: '2026-12-01' }, locale: 'de' };
}
