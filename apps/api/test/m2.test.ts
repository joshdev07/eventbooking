/**
 * M2 acceptance tests T-15 to T-30 (briefing 10.2), API side, against a real PostgreSQL.
 * UI parts (QR rendering, camera, green/red screen) are checked in the browser / on devices.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseCsv } from '../src/lib/csv.js';
import { auth, createEvent, importJson, registrationBody, setupApp, TEST_DB, tokensOf, type TestCtx } from './helpers.js';

const PIN = '24681357';

describe.skipIf(!TEST_DB)('M2 QR ticket and team area', () => {
  let ctx: TestCtx;
  let ev: Awaited<ReturnType<typeof createEvent>>;
  let staffToken: string;
  const guests: Record<string, { invite_token: string }> = {};
  const qr: Record<string, string> = {};

  const staff = (token = staffToken) => ({ authorization: `Bearer ${token}` });
  const scan = (qr_text: string, event_day_id = ev.day1, token = staffToken) =>
    ctx.app.inject({ method: 'POST', url: '/v1/staff/scan', headers: staff(token), payload: { event_day_id, qr_text } });
  const overview = async (dayId = ev.day1) =>
    (await ctx.app.inject({ method: 'GET', url: `/v1/staff/overview?event_day_id=${dayId}`, headers: staff() })).json();
  const register = (name: string, dayId: string, party = 1) =>
    ctx.app.inject({ method: 'PUT', url: `/v1/public/invites/${guests[name]!.invite_token}/registration`, payload: registrationBody(dayId, party) });

  beforeAll(async () => {
    // Tests scan far faster than a door; the real limit has its own test below.
    ctx = await setupApp({ RATE_SCAN_PER_SESSION_PER_SEC: '1000' });
    ev = await createEvent(ctx, { companions_max: 1 });
    await importJson(ctx, ev.eventId, ['anna', 'ben', 'clara', 'david', 'eva', 'finn'].map((n) => ({
      email: `${n}@example.com`, first_name: n[0]!.toUpperCase() + n.slice(1), last_name: 'Muster', company: `${n} GmbH`,
    })));
    for (const g of await tokensOf(ctx.db, ev.eventId)) guests[g.email.split('@')[0]!] = g;
    expect((await register('anna', ev.day1, 2)).statusCode).toBe(201);
    expect((await register('ben', ev.day1)).statusCode).toBe(201);
    expect((await register('clara', ev.day2)).statusCode).toBe(201);
    expect((await register('david', ev.day1)).statusCode).toBe(201);
    expect((await register('eva', ev.day1)).statusCode).toBe(201);
    const pin = await ctx.app.inject({
      method: 'POST', url: `/v1/admin/events/${ev.eventId}/staff-access`, headers: auth(ctx.adminKey), payload: { label: 'door team', pin: PIN },
    });
    expect(pin.statusCode).toBe(200);
  });
  afterAll(async () => {
    await ctx?.close();
  });

  it('T-15 ticket before qr_released_at -> 403 qr_not_released', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: `/v1/public/invites/${guests.anna!.invite_token}/ticket` });
    expect(res.statusCode).toBe(403);
    expect(res.json().error.code).toBe('qr_not_released');
    const noReg = await ctx.app.inject({ method: 'GET', url: `/v1/public/invites/${guests.finn!.invite_token}/ticket` });
    expect(noReg.json().error.code).toBe('no_registration');
  });

  it('T-16 release QR (config change, no redeploy) -> ticket with QR text', async () => {
    const rel = await ctx.app.inject({
      method: 'PATCH', url: `/v1/admin/events/${ev.eventId}`, headers: auth(ctx.adminKey), payload: { qr_released_at: new Date(Date.now() - 1000).toISOString() },
    });
    expect(rel.statusCode).toBe(200);
    for (const n of ['anna', 'ben', 'clara', 'david', 'eva']) {
      const res = await ctx.app.inject({ method: 'GET', url: `/v1/public/invites/${guests[n]!.invite_token}/ticket` });
      expect(res.statusCode).toBe(200);
      qr[n] = res.json().qr_text;
    }
    const anna = (await ctx.app.inject({ method: 'GET', url: `/v1/public/invites/${guests.anna!.invite_token}/ticket` })).json();
    expect(anna).toMatchObject({ name: 'Anna Muster', company: 'anna GmbH', day: '2027-02-24', party_size: 2 });
    expect(anna.qr_text).toMatch(/^https:\/\/pass\.example\.org\/t\/[0-9A-Z]{26}$/);
    const invite = (await ctx.app.inject({ method: 'GET', url: `/v1/public/invites/${guests.anna!.invite_token}` })).json();
    expect(invite.event.qr_released).toBe(true);
  });

  it('T-17 the QR text carries no personal data, only the ticket token', () => {
    const path = new URL(qr.anna!).pathname;
    expect(path).toMatch(/^\/t\/[0-9A-Z]{26}$/);
    expect(path).not.toMatch(/anna|muster/i);
    expect(qr.anna).not.toContain(guests.anna!.invite_token);
  });

  it('T-18 staff login with correct PIN -> session and days', async () => {
    const res = await ctx.app.inject({ method: 'POST', url: '/v1/staff/login', payload: { event_slug: ev.slug, pin: PIN, device_label: 'door 1' } });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('no-store');
    const b = res.json();
    staffToken = b.token;
    expect(b.token.length).toBeGreaterThanOrEqual(43);
    expect(new Date(b.expires_at).getTime() - Date.now()).toBeGreaterThan(11.9 * 3600_000);
    expect(b.event).toMatchObject({ slug: ev.slug, timezone: 'Europe/Berlin' });
    expect(b.days.map((d: { day: string }) => d.day)).toEqual(['2027-02-24', '2027-02-25']);
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/staff/overview?event_day_id=${ev.day1}` })).statusCode).toBe(401);
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/staff/overview?event_day_id=${ev.day1}`, headers: staff('wrong') })).statusCode).toBe(401);
  });

  it('T-20 scan valid ticket for today -> green with name, company, party size; count rises', async () => {
    const before = await overview();
    const res = await scan(qr.anna!);
    expect(res.statusCode).toBe(200);
    const b = res.json();
    expect(b).toMatchObject({ result: 'ok', color: 'green', guest: { name: 'Anna Muster', company: 'anna GmbH' }, party_size: 2 });
    expect(b.checkin_id).toBeTruthy();
    expect(b.day_counts).toEqual({ capacity: 200, checked_in: before.checked_in_headcount + 2 });
    expect((await overview()).checked_in_headcount).toBe(before.checked_in_headcount + 2);
  });

  it('T-21 same ticket again -> red already_checked_in with first time', async () => {
    const b = (await scan(qr.anna!)).json();
    expect(b).toMatchObject({ result: 'already_checked_in', color: 'red' });
    expect(new Date(b.first_checkin_at).getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect(b.message).toMatch(/^Already admitted at \d{2}:\d{2}$/);
  });

  it('after the door scan the invitation shows the check-in; change and cancel are refused', async () => {
    const tok = guests.anna!.invite_token;
    const invite = (await ctx.app.inject({ method: 'GET', url: `/v1/public/invites/${tok}` })).json();
    expect(new Date(invite.registration.checked_in_at).getTime()).toBeGreaterThan(Date.now() - 60_000);
    expect((await register('anna', ev.day1, 1)).statusCode).toBe(409);
    expect((await ctx.app.inject({ method: 'DELETE', url: `/v1/public/invites/${tok}/registration` })).statusCode).toBe(409);
    const notYet = (await ctx.app.inject({ method: 'GET', url: `/v1/public/invites/${guests.ben!.invite_token}` })).json();
    expect(notYet.registration.checked_in_at).toBeNull();
  });

  it('T-22 ticket for the other day -> red wrong_day naming the right day', async () => {
    const b = (await scan(qr.clara!)).json();
    expect(b).toMatchObject({ result: 'wrong_day', color: 'red', valid_day: '2027-02-25' });
  });

  it('T-23 garbage -> red invalid (other site, random text, unknown token, other path)', async () => {
    const token = qr.ben!.split('/t/')[1]!;
    for (const text of [
      'https://evil.example.com/t/' + token,
      'random text',
      'https://pass.example.org/t/7QJ3ZK0M4V8N2R5T9XWBC6D1HF',
      'https://pass.example.org/i/' + token,
      '',
    ]) {
      const res = await scan(text);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toMatchObject({ result: 'invalid', color: 'red' });
      expect(res.json().guest).toBeUndefined();
    }
  });

  it('T-24 cancelled registration -> red cancelled', async () => {
    expect((await ctx.app.inject({ method: 'DELETE', url: `/v1/public/invites/${guests.eva!.invite_token}/registration` })).statusCode).toBe(204);
    expect((await scan(qr.eva!)).json()).toMatchObject({ result: 'cancelled', color: 'red' });
  });

  it('T-25 undo -> count falls, second scan green again, audit entries exist', async () => {
    const first = (await scan(qr.ben!)).json();
    expect(first.result).toBe('ok');
    const before = (await overview()).checked_in_headcount;
    const undo = await ctx.app.inject({
      method: 'POST', url: `/v1/staff/checkins/${first.checkin_id}/undo`, headers: staff(), payload: { reason: 'mis-scan' },
    });
    expect(undo.statusCode).toBe(200);
    expect((await overview()).checked_in_headcount).toBe(before - 1);
    const twice = await ctx.app.inject({ method: 'POST', url: `/v1/staff/checkins/${first.checkin_id}/undo`, headers: staff(), payload: {} });
    expect(twice.statusCode).toBe(409);
    expect((await scan(qr.ben!)).json().result).toBe('ok');
    const { rows } = await ctx.db.query(`SELECT action FROM audit_log WHERE object_id = $1 ORDER BY id`, [first.checkin_id]);
    expect(rows.map((r) => r.action)).toEqual(['checkin.create', 'checkin.undo']);
    const { rows: c } = await ctx.db.query(`SELECT undone_reason FROM checkins WHERE id = $1`, [first.checkin_id]);
    expect(c[0].undone_reason).toBe('mis-scan');
  });

  it('T-27 manual admit by name search -> method manual', async () => {
    const found = await ctx.app.inject({ method: 'GET', url: `/v1/staff/guests?event_day_id=${ev.day1}&q=david`, headers: staff() });
    expect(found.statusCode).toBe(200);
    const items = found.json().items;
    expect(items).toHaveLength(1);
    expect(items[0]).toMatchObject({ name: 'David Muster', company: 'david GmbH', party_size: 1, status: 'registered', checkin_id: null });
    expect(Object.keys(items[0]).sort()).toEqual(['checked_in_at', 'checkin_id', 'company', 'name', 'party_size', 'registration_id', 'status']);
    const res = await ctx.app.inject({
      method: 'POST', url: '/v1/staff/checkins', headers: staff(),
      payload: { registration_id: items[0].registration_id, method: 'manual', event_day_id: ev.day1 },
    });
    expect(res.json()).toMatchObject({ result: 'ok', color: 'green' });
    const { rows } = await ctx.db.query('SELECT method FROM checkins WHERE id = $1', [res.json().checkin_id]);
    expect(rows[0].method).toBe('manual');
    const after = (await ctx.app.inject({ method: 'GET', url: `/v1/staff/guests?event_day_id=${ev.day1}&q=muster`, headers: staff() })).json();
    expect(after.items.find((i: { name: string }) => i.name === 'David Muster').status).toBe('checked_in');
    expect(after.items.find((i: { name: string }) => i.name === 'Eva Muster').status).toBe('cancelled');
    expect(after.items.some((i: { name: string }) => i.name === 'Clara Muster')).toBe(false); // other day
    const short = await ctx.app.inject({ method: 'GET', url: `/v1/staff/guests?event_day_id=${ev.day1}&q=d`, headers: staff() });
    expect(short.statusCode).toBe(400);
  });

  it('guest list without a search term: all guests of the day, A-Z, page by page', async () => {
    const page = (cursor?: string) =>
      ctx.app.inject({
        method: 'GET',
        url: `/v1/staff/guests?event_day_id=${ev.day1}&limit=2${cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''}`,
        headers: staff(),
      });
    const names: string[] = [];
    let cursor: string | undefined;
    let pages = 0;
    do {
      const res = await page(cursor);
      expect(res.statusCode).toBe(200);
      const body = res.json();
      expect(body.items.length).toBeLessThanOrEqual(2);
      names.push(...body.items.map((i: { name: string }) => i.name));
      cursor = body.next_cursor ?? undefined;
      pages++;
    } while (cursor && pages < 10);
    // Day 1: anna, ben, david, eva (cancelled earlier, still listed); clara is on day 2.
    expect(names).toEqual(['Anna Muster', 'Ben Muster', 'David Muster', 'Eva Muster']);
    expect(pages).toBe(2);
    expect(new Set(names).size).toBe(names.length);

    const all = (await ctx.app.inject({ method: 'GET', url: `/v1/staff/guests?event_day_id=${ev.day1}`, headers: staff() })).json();
    expect(all.items).toHaveLength(4);
    expect(all.next_cursor).toBeNull();

    const badCursor = await page('not-a-cursor');
    expect(badCursor.statusCode).toBe(400);
    const tooMany = await ctx.app.inject({ method: 'GET', url: `/v1/staff/guests?event_day_id=${ev.day1}&limit=500`, headers: staff() });
    expect(tooMany.statusCode).toBe(400);
  });

  it('event picker lists events with team access and no guest data', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: '/v1/staff/events' });
    expect(res.statusCode).toBe(200);
    const items = res.json().items as { slug: string }[];
    const mine = items.find((e) => e.slug === ev.slug);
    expect(mine).toBeDefined();
    expect(Object.keys(mine!).sort()).toEqual(['first_day', 'last_day', 'location_text', 'name', 'slug']);
    // An event without a team PIN is not offered.
    const noPin = await createEvent(ctx, { slug: 'no-pin-event' });
    const again = (await ctx.app.inject({ method: 'GET', url: '/v1/staff/events' })).json().items as { slug: string }[];
    expect(again.some((e) => e.slug === 'no-pin-event')).toBe(false);
    expect(noPin.eventId).toBeTruthy();
  });

  it('T-28 overview reflects scans from another device immediately', async () => {
    const other = (await ctx.app.inject({ method: 'POST', url: '/v1/staff/login', payload: { event_slug: ev.slug, pin: PIN, device_label: 'door 2' } })).json().token;
    const before = await overview();
    expect(before).toMatchObject({ day: '2027-02-24', capacity: 200, registered_headcount: 4, free_places: 196 });
    // Re-register Eva and scan her ticket on the second device.
    expect((await register('eva', ev.day1)).statusCode).toBe(201);
    const evaQr = (await ctx.app.inject({ method: 'GET', url: `/v1/public/invites/${guests.eva!.invite_token}/ticket` })).json().qr_text;
    expect((await scan(evaQr, ev.day1, other)).json().result).toBe('ok');
    const after = await overview();
    expect(after.checked_in_headcount).toBe(before.checked_in_headcount + 1);
    expect(after.registered_headcount).toBe(5);
    expect(after.last_checkin_at).toBeTruthy();
  });

  it('T-29 two devices scan the same ticket at the same moment -> one green, one red, one check-in', async () => {
    expect((await register('finn', ev.day1)).statusCode).toBe(201);
    const finnQr = (await ctx.app.inject({ method: 'GET', url: `/v1/public/invites/${guests.finn!.invite_token}/ticket` })).json().qr_text;
    const other = (await ctx.app.inject({ method: 'POST', url: '/v1/staff/login', payload: { event_slug: ev.slug, pin: PIN } })).json().token;
    const results = await Promise.all([scan(finnQr), scan(finnQr, ev.day1, other)]);
    expect(results.map((r) => r.json().color).sort()).toEqual(['green', 'red']);
    const { rows } = await ctx.db.query(
      `SELECT count(*)::int AS n FROM checkins c JOIN registrations r ON r.id = c.registration_id
       JOIN guests g ON g.id = r.guest_id WHERE g.email = 'finn@example.com' AND c.undone_at IS NULL`);
    expect(rows[0].n).toBe(1);
  });

  it('T-30 day list export: CSV for the chosen day only', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: `/v1/staff/export/day.csv?event_day_id=${ev.day1}`, headers: staff() });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-disposition']).toContain('day-2027-02-24.csv');
    const p = parseCsv(res.body);
    expect(p.headers).toEqual(['last_name', 'first_name', 'company', 'party_size', 'checked_in', 'checked_in_at']);
    const names = p.rows.map((r) => r.first_name).sort();
    expect(names).toEqual(['Anna', 'Ben', 'David', 'Eva', 'Finn']);
    expect(p.rows.find((r) => r.first_name === 'Anna')).toMatchObject({ party_size: '2', checked_in: 'yes' });
    expect(res.body).not.toMatch(/example\.com/);
    const day2 = parseCsv((await ctx.app.inject({ method: 'GET', url: `/v1/staff/export/day.csv?event_day_id=${ev.day2}`, headers: staff() })).body);
    expect(day2.rows.map((r) => r.first_name)).toEqual(['Clara']);
  });

  it('day list with sep=comma uses commas (English Excel), default stays semicolon', async () => {
    const url = `/v1/staff/export/day.csv?event_day_id=${ev.day1}`;
    const semi = (await ctx.app.inject({ method: 'GET', url, headers: staff() })).body;
    expect(semi.split('\r\n')[0]).toBe('\uFEFFlast_name;first_name;company;party_size;checked_in;checked_in_at');
    const comma = await ctx.app.inject({ method: 'GET', url: `${url}&sep=comma`, headers: staff() });
    expect(comma.statusCode).toBe(200);
    expect(comma.body.split('\r\n')[0]).toBe('\uFEFFlast_name,first_name,company,party_size,checked_in,checked_in_at');
    const p = parseCsv(comma.body);
    expect(p.delimiter).toBe(',');
    expect(p.rows).toHaveLength(5);
    expect((await ctx.app.inject({ method: 'GET', url: `${url}&sep=tab`, headers: staff() })).statusCode).toBe(400);
  });

  it('T-26 door safeguard: checked-in headcount would exceed capacity -> red day_full', async () => {
    // Capacity lowered after registrations (e.g. a fire-safety limit set on the day).
    const ov = await overview();
    await ctx.app.inject({
      method: 'PUT', url: `/v1/admin/events/${ev.eventId}/days/2027-02-25`, headers: auth(ctx.adminKey), payload: { capacity: 0 },
    });
    const b = (await scan(qr.clara!, ev.day2)).json();
    expect(b).toMatchObject({ result: 'day_full', color: 'red', day_counts: { capacity: 0, checked_in: 0 } });
    expect(ov.checked_in_headcount).toBeGreaterThan(0);
  });

  it('staff cannot see or act on another event', async () => {
    const other = await createEvent(ctx, { slug: 'other-event' });
    const res = await ctx.app.inject({ method: 'GET', url: `/v1/staff/overview?event_day_id=${other.day1}`, headers: staff() });
    expect(res.statusCode).toBe(404);
  });

  it('rotating the PIN ends existing sessions; logout ends one session', async () => {
    const t2 = (await ctx.app.inject({ method: 'POST', url: '/v1/staff/login', payload: { event_slug: ev.slug, pin: PIN } })).json().token;
    expect((await ctx.app.inject({ method: 'POST', url: '/v1/staff/logout', headers: staff(t2) })).statusCode).toBe(204);
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/staff/overview?event_day_id=${ev.day1}`, headers: staff(t2) })).statusCode).toBe(401);
    await ctx.app.inject({
      method: 'POST', url: `/v1/admin/events/${ev.eventId}/staff-access`, headers: auth(ctx.adminKey), payload: { label: 'door team', pin: '13572468' },
    });
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/staff/overview?event_day_id=${ev.day1}`, headers: staff() })).statusCode).toBe(401);
  });

  it('logs and audit details contain no PINs or tokens', async () => {
    const { rows } = await ctx.db.query('SELECT detail::text AS d FROM audit_log WHERE detail IS NOT NULL');
    const all = rows.map((r) => r.d).join('\n');
    expect(all).not.toContain(PIN);
    expect(all).not.toContain(staffToken);
    expect(all).not.toMatch(/example\.com/);
  });
});

describe.skipIf(!TEST_DB)('M2 scan rate limit', () => {
  it('more than 10 scans per second from one session -> 429', async () => {
    const ctx = await setupApp();
    try {
      const ev = await createEvent(ctx, { slug: 'rate-test' });
      await ctx.app.inject({ method: 'POST', url: `/v1/admin/events/${ev.eventId}/staff-access`, headers: auth(ctx.adminKey), payload: { label: 'door', pin: PIN } });
      const token = (await ctx.app.inject({ method: 'POST', url: '/v1/staff/login', payload: { event_slug: 'rate-test', pin: PIN } })).json().token;
      const codes = [];
      for (let i = 0; i < 11; i++) {
        codes.push((await ctx.app.inject({
          method: 'POST', url: '/v1/staff/scan', headers: { authorization: `Bearer ${token}` }, payload: { event_day_id: ev.day1, qr_text: 'x' },
        })).statusCode);
      }
      expect(codes.slice(0, 10).every((c) => c === 200)).toBe(true);
      expect(codes[10]).toBe(429);
    } finally {
      await ctx.close();
    }
  });
});

describe.skipIf(!TEST_DB)('M2 PIN lockout (T-19)', () => {
  let ctx: TestCtx;
  beforeAll(async () => {
    ctx = await setupApp();
  });
  afterAll(async () => {
    await ctx?.close();
  });

  it('T-19 5 wrong PINs lock for 15 minutes; the correct PIN is refused during the lock', async () => {
    const ev = await createEvent(ctx, { slug: 'lock-test' });
    await ctx.app.inject({ method: 'POST', url: `/v1/admin/events/${ev.eventId}/staff-access`, headers: auth(ctx.adminKey), payload: { label: 'door', pin: PIN } });
    const login = (pin: string) => ctx.app.inject({ method: 'POST', url: '/v1/staff/login', payload: { event_slug: 'lock-test', pin } });

    const codes: number[] = [];
    for (let i = 0; i < 4; i++) codes.push((await login('11111111')).statusCode);
    expect(codes).toEqual([401, 401, 401, 401]);
    const fifth = await login('11111111');
    expect(fifth.statusCode).toBe(423);
    expect(fifth.json().error.code).toBe('pin_locked');
    const retry = Number(fifth.headers['retry-after']);
    expect(retry).toBeGreaterThan(14 * 60);
    expect(retry).toBeLessThanOrEqual(15 * 60);

    const correct = await login(PIN);
    expect(correct.statusCode).toBe(423);

    // After the lock expires the correct PIN works again (simulate time passing).
    await ctx.db.query(`UPDATE staff_access SET locked_until = now() - interval '1 second'`);
    expect((await login(PIN)).statusCode).toBe(200);
    const { rows } = await ctx.db.query('SELECT pin_hash FROM staff_access');
    expect(rows[0].pin_hash).toMatch(/^\$argon2id\$/);
  });

  it('a correct PIN resets the failure counter', async () => {
    const ev = await createEvent(ctx, { slug: 'reset-test' });
    await ctx.app.inject({ method: 'POST', url: `/v1/admin/events/${ev.eventId}/staff-access`, headers: auth(ctx.adminKey), payload: { label: 'door', pin: PIN } });
    const login = (pin: string) => ctx.app.inject({ method: 'POST', url: '/v1/staff/login', payload: { event_slug: 'reset-test', pin } });
    for (let i = 0; i < 4; i++) await login('11111111');
    expect((await login(PIN)).statusCode).toBe(200);
    for (let i = 0; i < 4; i++) expect((await login('11111111')).statusCode).toBe(401);
  });
});
