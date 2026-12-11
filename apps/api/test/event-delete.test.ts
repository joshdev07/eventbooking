/**
 * Deleting an event (decision D17): typed confirmation, who may do it, and that everything of the
 * event is gone while other events stay. Against a real PostgreSQL.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/lib/ids.js';
import { newApiKey, sha256Hex } from '../src/lib/tokens.js';
import { deleteConfirmMatches } from '../src/services/purge.js';
import { auth, createEvent, importJson, registrationBody, setupApp, TEST_DB, tokensOf, type TestCtx } from './helpers.js';

describe('delete confirmation text', () => {
  it('ignores spaces and letter case, but needs the words and the name', () => {
    expect(deleteConfirmMatches('confirm delete Open House 2027', 'Open House 2027')).toBe(true);
    expect(deleteConfirmMatches('  CONFIRM   delete open house  2027 ', 'Open House 2027')).toBe(true);
    expect(deleteConfirmMatches('delete Open House 2027', 'Open House 2027')).toBe(false);
    expect(deleteConfirmMatches('confirm delete Open House', 'Open House 2027')).toBe(false);
  });
});

describe.skipIf(!TEST_DB)('POST /v1/admin/events/:id/delete', () => {
  let ctx: TestCtx;
  let ev: Awaited<ReturnType<typeof createEvent>>;
  let keep: Awaited<ReturnType<typeof createEvent>>;
  const NAME = 'Open House Test';
  const del = (eventId: string, confirm: string, key = ctx.adminKey) =>
    ctx.app.inject({ method: 'POST', url: `/v1/admin/events/${eventId}/delete`, headers: auth(key), payload: { confirm } });

  beforeAll(async () => {
    ctx = await setupApp();
    ev = await createEvent(ctx, { slug: 'to-delete' });
    keep = await createEvent(ctx, { slug: 'to-keep' });
    for (const e of [ev, keep]) {
      await importJson(ctx, e.eventId, [{ email: 'anna@example.com', first_name: 'Anna', last_name: 'Albers' }]);
      const [t] = await tokensOf(ctx.db, e.eventId);
      const reg = await ctx.app.inject({ method: 'PUT', url: `/v1/public/invites/${t!.invite_token}/registration`, payload: registrationBody(e.day1) });
      expect(reg.statusCode).toBe(201);
    }
    // Door team PIN, a staff session and a check-in on the event to delete.
    await ctx.app.inject({
      method: 'POST', url: `/v1/admin/events/${ev.eventId}/staff-access`, headers: auth(ctx.adminKey), payload: { label: 'door', pin: '13572468' },
    });
    const staff = (await ctx.app.inject({ method: 'POST', url: '/v1/staff/login', payload: { event_slug: ev.slug, pin: '13572468' } })).json().token as string;
    const hit = (await ctx.app.inject({
      method: 'GET', url: `/v1/staff/guests?event_day_id=${ev.day1}&q=anna`, headers: { authorization: `Bearer ${staff}` },
    })).json().items[0];
    const admit = await ctx.app.inject({
      method: 'POST', url: '/v1/staff/checkins', headers: { authorization: `Bearer ${staff}` },
      payload: { registration_id: hit.registration_id, method: 'manual', event_day_id: ev.day1 },
    });
    expect(admit.json().result).toBe('ok');
    await ctx.db.query('INSERT INTO api_keys (id, name, key_hash, scopes, event_id) VALUES ($1,$2,$3,$4,$5)',
      [uuidv7(), 'bound', sha256Hex(newApiKey()), ['guests:read'], ev.eventId]);
  });
  afterAll(async () => {
    await ctx?.close();
  });

  it('refuses a wrong confirmation text', async () => {
    const res = await del(ev.eventId, `confirm delete ${NAME} please`);
    expect(res.statusCode).toBe(400);
    expect(res.json().error.message).toContain(`confirm delete ${NAME}`);
  });

  it('refuses an integration key without purge:write', async () => {
    const key = newApiKey();
    await ctx.db.query('INSERT INTO api_keys (id, name, key_hash, scopes) VALUES ($1,$2,$3,$4)',
      [uuidv7(), 'integration', sha256Hex(key), ['events:write', 'guests:write']]);
    const res = await del(ev.eventId, `confirm delete ${NAME}`, key);
    expect(res.statusCode).toBe(403);
  });

  it('deletes the event and everything in it, other events stay', async () => {
    const res = await del(ev.eventId, ` Confirm delete  ${NAME.toLowerCase()} `);
    expect(res.statusCode).toBe(200);
    expect(res.json().deleted).toBe(true);
    expect(res.json().counts).toMatchObject({ guests: 1, registrations: 1, checkins: 1, days: 2, staff_access: 1, api_keys: 1 });

    for (const table of ['events WHERE id', 'event_days WHERE event_id', 'guests WHERE event_id', 'staff_access WHERE event_id',
      'api_keys WHERE event_id', 'import_batches WHERE event_id', 'outbox WHERE event_id']) {
      const r = await ctx.db.query(`SELECT count(*)::int AS n FROM ${table} = $1`, [ev.eventId]);
      expect(r.rows[0].n, table).toBe(0);
    }
    const audit = await ctx.db.query("SELECT detail FROM audit_log WHERE action = 'event.delete' AND object_id = $1", [ev.eventId]);
    expect(audit.rows[0].detail.slug).toBe('to-delete');

    expect((await ctx.app.inject({ method: 'GET', url: `/v1/admin/events/${ev.eventId}`, headers: auth(ctx.adminKey) })).statusCode).toBe(404);
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/admin/events/${keep.eventId}`, headers: auth(ctx.adminKey) })).json().guests_total).toBe(1);
    // The short name is free again.
    expect((await createEvent(ctx, { slug: 'to-delete' })).slug).toBe('to-delete');
  });
});
