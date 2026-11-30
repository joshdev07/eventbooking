/**
 * Integration test: migrations run from scratch (M0 acceptance). Needs TEST_DATABASE_URL;
 * the database is wiped (schema public dropped). Skipped when not set.
 */
import { describe, expect, it } from 'vitest';
import pg from 'pg';
import { migrate } from '../src/migrate.js';

const url = process.env.TEST_DATABASE_URL;

describe.skipIf(!url)('migrations from scratch', () => {
  it('creates all tables and is idempotent', async () => {
    const admin = new pg.Client({ connectionString: url });
    await admin.connect();
    await admin.query('DROP SCHEMA public CASCADE; CREATE SCHEMA public;');

    const first = await migrate(url!, () => undefined);
    expect(first).toContain('0001_init.sql');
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

    // The partial unique index enforces one active check-in per registration.
    const idx = await admin.query(`SELECT indexdef FROM pg_indexes WHERE indexname = 'checkins_one_active'`);
    expect(idx.rows[0].indexdef).toMatch(/WHERE \(undone_at IS NULL\)/);
    await admin.end();
  });
});
