/**
 * Read endpoints behind the web admin portal (/admin): who am I, event list, event dashboard,
 * guest list and a single guest's link. Against a real PostgreSQL.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { uuidv7 } from '../src/lib/ids.js';
import { newApiKey, sha256Hex } from '../src/lib/tokens.js';
import { auth, createEvent, importJson, registrationBody, setupApp, TEST_DB, tokensOf, type TestCtx } from './helpers.js';

describe.skipIf(!TEST_DB)('admin portal endpoints', () => {
  let ctx: TestCtx;
  let ev: Awaited<ReturnType<typeof createEvent>>;
  let other: Awaited<ReturnType<typeof createEvent>>;
  let boundKey: string;
  let readOnlyKey: string;
  const tokens: Record<string, string> = {};

  const get = (url: string, key = ctx.adminKey) => ctx.app.inject({ method: 'GET', url, headers: auth(key) });

  async function addKey(scopes: string[], eventId: string | null) {
    const key = newApiKey();
    await ctx.db.query('INSERT INTO api_keys (id, name, key_hash, scopes, event_id) VALUES ($1,$2,$3,$4,$5)',
      [uuidv7(), 'portal test', sha256Hex(key), scopes, eventId]);
    return key;
  }

  beforeAll(async () => {
    ctx = await setupApp();
    ev = await createEvent(ctx, { slug: 'portal-main', companions_max: 1 });
    other = await createEvent(ctx, { slug: 'portal-other' });
    await importJson(ctx, ev.eventId, [
      { email: 'anna@example.com', first_name: 'Anna', last_name: 'Albers', company: 'Alpha GmbH', external_id: 'LP-1' },
      { email: 'ben@example.com', first_name: 'Ben', last_name: 'Becker', company: 'Beta AG' },
      { email: 'cora@example.com', first_name: 'Cora', last_name: 'Clausen' },
      { email: 'dana@example.com', first_name: 'Dana', last_name: 'Dorn' },
    ]);
    for (const t of await tokensOf(ctx.db, ev.eventId)) tokens[t.email.split('@')[0]!] = t.invite_token;
    const reg = (n: string, day: string, party = 1) =>
      ctx.app.inject({ method: 'PUT', url: `/v1/public/invites/${tokens[n]}/registration`, payload: registrationBody(day, party) });
    expect((await reg('anna', ev.day1, 2)).statusCode).toBe(201);
    expect((await reg('ben', ev.day2)).statusCode).toBe(201);
    expect((await reg('cora', ev.day1)).statusCode).toBe(201);
    expect((await ctx.app.inject({ method: 'DELETE', url: `/v1/public/invites/${tokens.cora}/registration` })).statusCode).toBeLessThan(300);
    // Anna checked in at the door.
    await ctx.app.inject({
      method: 'POST', url: `/v1/admin/events/${ev.eventId}/staff-access`, headers: auth(ctx.adminKey), payload: { label: 'door', pin: '13572468' },
    });
    const login = await ctx.app.inject({ method: 'POST', url: '/v1/staff/login', payload: { event_slug: ev.slug, pin: '13572468' } });
    const staffToken = login.json().token as string;
    const hit = (await ctx.app.inject({
      method: 'GET', url: `/v1/staff/guests?event_day_id=${ev.day1}&q=anna`, headers: { authorization: `Bearer ${staffToken}` },
    })).json().items[0];
    const admit = await ctx.app.inject({
      method: 'POST', url: '/v1/staff/checkins', headers: { authorization: `Bearer ${staffToken}` },
      payload: { registration_id: hit.registration_id, method: 'manual', event_day_id: ev.day1 },
    });
    expect(admit.json().result).toBe('ok');

    boundKey = await addKey(['guests:read'], ev.eventId);
    readOnlyKey = await addKey(['exports:read'], null);
  });
  afterAll(async () => {
    await ctx?.close();
  });

  it('me: scopes and binding; no key -> 401', async () => {
    expect((await get('/v1/admin/me')).json()).toMatchObject({ event_id: null });
    expect((await get('/v1/admin/me', boundKey)).json()).toEqual({ scopes: ['guests:read'], event_id: ev.eventId });
    expect((await ctx.app.inject({ method: 'GET', url: '/v1/admin/me' })).statusCode).toBe(401);
    expect((await get('/v1/admin/me', 'ek_live_wrong')).statusCode).toBe(401);
  });

  it('event list: all events for a global key, only its own for a bound key', async () => {
    const all = (await get('/v1/admin/events')).json().items as { slug: string; first_day: string; last_day: string }[];
    expect(all.map((e) => e.slug).sort()).toEqual(['portal-main', 'portal-other']);
    expect(all[0]).toMatchObject({ first_day: '2027-02-24', last_day: '2027-02-25', registration_open: true, qr_released_at: null });
    const bound = (await get('/v1/admin/events', boundKey)).json().items as { slug: string }[];
    expect(bound.map((e) => e.slug)).toEqual(['portal-main']);
  });

  it('event summary: per-day counts, guest totals, door access; bound key blocked on other events', async () => {
    const res = await get(`/v1/admin/events/${ev.eventId}`);
    expect(res.statusCode).toBe(200);
    const s = res.json();
    expect(s.event).toMatchObject({ id: ev.eventId, slug: 'portal-main', companions_max: 1 });
    expect(s.guests_total).toBe(4);
    expect(s.guests_registered).toBe(2);
    expect(s.days).toHaveLength(2);
    expect(s.days[0]).toMatchObject({
      event_day_id: ev.day1, day: '2027-02-24', capacity: 200, registrations: 1, registered_headcount: 2, checked_in_headcount: 2, free: 198,
    });
    expect(s.days[1]).toMatchObject({ registrations: 1, registered_headcount: 1, checked_in_headcount: 0, free: 199 });
    expect(s.staff_access).toEqual([expect.objectContaining({ label: 'door', active: true, locked_until: null })]);
    expect(JSON.stringify(s)).not.toMatch(/example\.com|pin_hash/);
    expect((await get(`/v1/admin/events/${other.eventId}`, boundKey)).statusCode).toBe(403);
  });

  it('guest list: A-Z with status, search, filters and pages', async () => {
    const url = `/v1/admin/events/${ev.eventId}/guest-list`;
    const all = (await get(url)).json();
    expect(all.next_cursor).toBeNull();
    expect(all.items.map((g: { first_name: string; status: string }) => `${g.first_name}:${g.status}`))
      .toEqual(['Anna:checked_in', 'Ben:confirmed', 'Cora:cancelled', 'Dana:not_registered']);
    expect(all.items[0]).toMatchObject({ external_id: 'LP-1', email: 'anna@example.com', day: '2027-02-24', party_size: 2 });

    const p1 = (await get(`${url}?limit=3`)).json();
    expect(p1.items).toHaveLength(3);
    const p2 = (await get(`${url}?limit=3&cursor=${p1.next_cursor}`)).json();
    expect(p2.items.map((g: { first_name: string }) => g.first_name)).toEqual(['Dana']);
    expect(p2.next_cursor).toBeNull();

    const byName = (q: string) => get(`${url}?q=${encodeURIComponent(q)}`).then((r) => r.json().items.map((g: { first_name: string }) => g.first_name));
    expect(await byName('beta')).toEqual(['Ben']);
    expect(await byName('LP-1')).toEqual(['Anna']);
    expect(await byName('dana@')).toEqual(['Dana']);
    expect(await byName('%%')).toEqual([]); // wildcards are matched literally
    expect((await get(`${url}?q=a`)).statusCode).toBe(400);

    const day2 = (await get(`${url}?event_day_id=${ev.day2}`)).json().items;
    expect(day2.map((g: { first_name: string }) => g.first_name)).toEqual(['Ben']);
    const open = (await get(`${url}?status=not_registered`)).json().items;
    expect(open.map((g: { first_name: string }) => g.first_name)).toEqual(['Dana']);

    expect((await get(`${url}?cursor=nope`)).statusCode).toBe(400);
    expect((await get(url, readOnlyKey)).statusCode).toBe(403);
    expect((await get(url, boundKey)).statusCode).toBe(200);
  });

  it('single guest link: needs links:read, audited without the token', async () => {
    const anna = (await get(`/v1/admin/events/${ev.eventId}/guest-list?q=anna`)).json().items[0];
    const res = await get(`/v1/admin/events/${ev.eventId}/guests/${anna.guest_id}/link`);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ invite_link: `https://pass.example.org/i/${tokens.anna}`, invite_code: expect.stringMatching(/^[A-Z0-9]{4}-[A-Z0-9]{4}$/) });
    expect((await get(`/v1/admin/events/${ev.eventId}/guests/${anna.guest_id}/link`, boundKey)).statusCode).toBe(403);
    expect((await get(`/v1/admin/events/${other.eventId}/guests/${anna.guest_id}/link`)).statusCode).toBe(404);
    const audit = await ctx.db.query(`SELECT detail FROM audit_log WHERE action = 'guest.link_viewed' AND object_id = $1`, [anna.guest_id]);
    expect(audit.rowCount).toBe(1);
    expect(JSON.stringify(audit.rows[0])).not.toContain(tokens.anna!);
  });
});
