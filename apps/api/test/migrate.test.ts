/**
 * Integration test: migrations run from scratch (M0 acceptance). Needs TEST_DATABASE_URL;
 * the database is wiped (schema public dropped). Skipped when not set.
 */
import { describe, expect, it } from 'vitest';
import pg from 'pg';
import { pgConfig } from '../src/db.js';
import { migrate } from '../src/migrate.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('migrations from scratch', () => {
  it('creates all tables and is idempotent', async () => {
    const admin = new pg.Client(pgConfig(url!));
    await admin.connect();
    await admin.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');

    const first = await migrate(url!, () => undefined);
    expect(first).toEqual(expect.arrayContaining(['0001_init.sql', '0002_row_level_security.sql']));
    const second = await migrate(url!, () => undefined);
    expect(second).toEqual([]);

    const { rows } = await admin.query<{ table_name: string }>(
      `SELECT table_name FROM information_schema.tables WHERE table_schema = 'public' ORDER BY table_name`,
    );
    expect(rows.map((r) => r.table_name)).toEqual(
      expect.arrayContaining([
        'api_keys', 'audit_log', 'checkins', 'event_days', 'events', 'guests', 'import_batches',
        'outbox', 'registrations', 'schema_migrations', 'staff_access', 'staff_sessions',
      ]),
    );

    // Row level security is on for every table (Supabase's Data API must not reach them).
    const noRls = await admin.query(
      `SELECT relname FROM pg_class WHERE relnamespace = 'public'::regnamespace AND relkind = 'r' AND NOT relrowsecurity`,
    );
    expect(noRls.rows).toEqual([]);

    // The partial unique index enforces one active check-in per registration.
    const idx = await admin.query(`SELECT indexdef FROM pg_indexes WHERE indexname = 'checkins_one_active'`);
    expect(idx.rows[0].indexdef).toMatch(/WHERE \(undone_at IS NULL\)/);
    await admin.end();
  });
});
