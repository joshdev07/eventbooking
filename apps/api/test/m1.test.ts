/**
 * M1 acceptance tests T-01 to T-14 (briefing 10.1) against a real PostgreSQL.
 * Needs TEST_DATABASE_URL; the database is wiped.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseCsv } from '../src/lib/csv.js';
import { auth, createEvent, importJson, registrationBody, setupApp, TEST_DB, tokensOf, type TestCtx } from './helpers.js';

const CSV_T01 = [
  'external_id;email;first_name;last_name;company;job_title;locale;segment;preferred_day',
  'LP-1;anna@example.com;Anna;Muster;Beispiel GmbH;CTO;de;partner;2027-02-24',
  'LP-2;ben@example.com;Ben;Probe;"Muster; AG";Engineer;en;;',
  'LP-3;clara@example.com;Clara;Test;=1+1;Lead;de;;',
  'LP-4;david@example.com;David;Beispiel;Demo GmbH;;de;;',
  'LP-5;eva@example.com;Eva;Weber;Test SE;Buyer;;;',
  'LP-6;ANNA@example.com;Anna2;Dup;X;;de;;',
  'LP-7;not-an-email;Bad;Mail;X;;de;;',
].join('\n');

describe.skipIf(!TEST_DB)('M1 guest flow and admin API', () => {
  let ctx: TestCtx;
  let ev: Awaited<ReturnType<typeof createEvent>>;

  beforeAll(async () => {
    ctx = await setupApp();
    ev = await createEvent(ctx);
  });
  afterAll(async () => {
    await ctx?.close();
  });

  const importCsv = (body: string, dry = false) =>
    ctx.app.inject({
      method: 'POST',
      url: `/v1/admin/events/${ev.eventId}/guests:import?dry_run=${dry}&filename=lp.csv`,
      headers: { ...auth(ctx.adminKey), 'content-type': 'text/csv' },
      payload: body,
    });

  it('T-01 import: dry run changes nothing; 5 created, 2 rejects with reasons', async () => {
    const dry = await importCsv(CSV_T01, true);
    expect(dry.statusCode).toBe(200);
    expect(dry.json()).toMatchObject({ dry_run: true, batch_id: null, created: 5, rejected: 2 });
    expect(await tokensOf(ctx.db, ev.eventId)).toHaveLength(0);

    const res = await importCsv(CSV_T01);
    const body = res.json();
    expect(body).toMatchObject({ rows_total: 7, created: 5, updated: 0, rejected: 2 });
    expect(body.batch_id).toBeTruthy();
    expect(body.rejects).toEqual([
      { row: 6, reason: 'duplicate_in_file' },
      { row: 7, reason: 'invalid_email' },
    ]);
    const batch = await ctx.db.query('SELECT report FROM import_batches WHERE id = $1', [body.batch_id]);
    expect(JSON.stringify(batch.rows[0].report)).not.toMatch(/example\.com/); // no personal data in the stored report
  });

  it('T-02 re-import: 0 created, tokens and codes unchanged', async () => {
    const before = await tokensOf(ctx.db, ev.eventId);
    const res = await importCsv(CSV_T01);
    expect(res.json()).toMatchObject({ created: 0, updated: 0, unchanged: 5, rejected: 2 });
    expect(await tokensOf(ctx.db, ev.eventId)).toEqual(before);
  });

  it('import upserts by email; JSON form works', async () => {
    const before = await tokensOf(ctx.db, ev.eventId);
    const r = await importJson(ctx, ev.eventId, [
      { external_id: 'LP-4', email: 'david@example.com', job_title: 'Plant Manager' },
      { email: 'EVA@example.com', company: 'Test SE 2' },
    ]);
    expect(r).toMatchObject({ created: 0, updated: 2, rejected: 0 });
    expect(await tokensOf(ctx.db, ev.eventId)).toEqual(before);
  });

  it('T-03 invite shows prefilled data and theme; only own data', async () => {
    await ctx.app.inject({
      method: 'PATCH', url: `/v1/admin/events/${ev.eventId}`, headers: auth(ctx.adminKey),
      payload: { theme: { colors: { primary: '#112233' } } },
    });
    const [anna] = (await tokensOf(ctx.db, ev.eventId)).filter((g) => g.email === 'anna@example.com');
    const res = await ctx.app.inject({ method: 'GET', url: `/v1/public/invites/${anna!.invite_token}` });
    expect(res.statusCode).toBe(200);
    const b = res.json();
    expect(b.guest).toMatchObject({ first_name: 'Anna', last_name: 'Muster', company: 'Beispiel GmbH', email: 'anna@example.com', preferred_day: '2027-02-24' });
    expect(b.event).toMatchObject({ name: 'Open House Test', theme: { colors: { primary: '#112233' } }, qr_released: false });
    expect(b.days).toHaveLength(2);
    expect(b.days[0]).toMatchObject({ day: '2027-02-24', capacity: 200, free: 200, open: true });
    expect(b.registration).toBeNull();
    expect(res.body).not.toContain('ben@example.com');
    expect(res.body).not.toContain(anna!.invite_code);
  });

  it('T-04 invalid tokens: same status and body for malformed and unknown', async () => {
    const a = await ctx.app.inject({ method: 'GET', url: '/v1/public/invites/not-a-token' });
    const b = await ctx.app.inject({ method: 'GET', url: '/v1/public/invites/7QJ3ZK0M4V8N2R5T9XWBC6D1HF' });
    expect(a.statusCode).toBe(404);
    expect(b.statusCode).toBe(404);
    const strip = (x: { error: { request_id: string } }) => ({ ...x.error, request_id: '' });
    expect(strip(a.json())).toEqual(strip(b.json()));
    expect(a.json().error.code).toBe('invalid_invite');
  });

  it('T-05 code resolves in lower case, with and without hyphen', async () => {
    const [anna] = (await tokensOf(ctx.db, ev.eventId)).filter((g) => g.email === 'anna@example.com');
    const code = anna!.invite_code.toLowerCase();
    for (const variant of [code, `${code.slice(0, 4)}-${code.slice(4)}`]) {
      const res = await ctx.app.inject({ method: 'POST', url: '/v1/public/code/resolve', payload: { event_slug: ev.slug, code: variant } });
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ invite_token: anna!.invite_token });
    }
  });

  it('code of another event resolves without event and with an outdated app slug', async () => {
    const other = await createEvent(ctx);
    await importJson(ctx, other.eventId, [{ email: 'olga@example.com', first_name: 'Olga', last_name: 'Other' }]);
    const [olga] = await tokensOf(ctx.db, other.eventId);
    const resolve = (payload: object) => ctx.app.inject({ method: 'POST', url: '/v1/public/code/resolve', remoteAddress: '10.7.7.7', payload });
    // App builds send one fixed slug: a guest of a newer event must still get in.
    for (const payload of [{ code: olga!.invite_code }, { event_slug: ev.slug, code: olga!.invite_code }]) {
      const res = await resolve(payload);
      expect(res.statusCode).toBe(200);
      expect(res.json()).toEqual({ invite_token: olga!.invite_token });
    }
    // New codes are unique across events.
    const all = await ctx.db.query('SELECT invite_code FROM guests WHERE deleted_at IS NULL');
    expect(new Set(all.rows.map((r) => r.invite_code)).size).toBe(all.rows.length);
  });

  it('T-06 11 wrong codes per minute from one IP -> 429 with Retry-After', async () => {
    const statuses: number[] = [];
    let last;
    for (let i = 0; i < 11; i++) {
      last = await ctx.app.inject({
        method: 'POST', url: '/v1/public/code/resolve', remoteAddress: '10.9.9.9',
        payload: { event_slug: ev.slug, code: 'ZZZZ-ZZZZ' },
      });
      statuses.push(last.statusCode);
    }
    expect(statuses.slice(0, 10).every((s) => s === 404)).toBe(true);
    expect(statuses[10]).toBe(429);
    expect(Number(last!.headers['retry-after'])).toBeGreaterThan(0);
    expect(last!.json().error.code).toBe('rate_limited');
  });

  it('T-07 register party size 1 on a day with free places -> 201, counted', async () => {
    const [ben] = (await tokensOf(ctx.db, ev.eventId)).filter((g) => g.email === 'ben@example.com');
    const res = await ctx.app.inject({
      method: 'PUT', url: `/v1/public/invites/${ben!.invite_token}/registration`, payload: registrationBody(ev.day1, 1),
    });
    expect(res.statusCode).toBe(201);
    expect(res.json()).toMatchObject({ status: 'confirmed', party_size: 1, event_day_id: ev.day1, day: '2027-02-24' });
    const inv = (await ctx.app.inject({ method: 'GET', url: `/v1/public/invites/${ben!.invite_token}` })).json();
    expect(inv.days[0].free).toBe(199);
    expect(inv.registration).toMatchObject({ party_size: 1, status: 'confirmed' });
    // Same request again = update (200), not a second registration
    const again = await ctx.app.inject({
      method: 'PUT', url: `/v1/public/invites/${ben!.invite_token}/registration`, payload: registrationBody(ev.day1, 1),
    });
    expect(again.statusCode).toBe(200);
  });

  it('T-08 party size above companions_max + 1 -> 422', async () => {
    const [clara] = (await tokensOf(ctx.db, ev.eventId)).filter((g) => g.email === 'clara@example.com');
    const res = await ctx.app.inject({
      method: 'PUT', url: `/v1/public/invites/${clara!.invite_token}/registration`, payload: registrationBody(ev.day1, 2),
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('party_size_invalid');
  });

  it('T-09 without consent -> 422 consent_required', async () => {
    const [clara] = (await tokensOf(ctx.db, ev.eventId)).filter((g) => g.email === 'clara@example.com');
    const res = await ctx.app.inject({
      method: 'PUT', url: `/v1/public/invites/${clara!.invite_token}/registration`, payload: registrationBody(ev.day1, 1, false),
    });
    expect(res.statusCode).toBe(422);
    expect(res.json().error.code).toBe('consent_required');
  });

  it('T-12 cancel, then register for the other day: places freed and re-counted', async () => {
    const [ben] = (await tokensOf(ctx.db, ev.eventId)).filter((g) => g.email === 'ben@example.com');
    const del = await ctx.app.inject({ method: 'DELETE', url: `/v1/public/invites/${ben!.invite_token}/registration` });
    expect(del.statusCode).toBe(204);
    let inv = (await ctx.app.inject({ method: 'GET', url: `/v1/public/invites/${ben!.invite_token}` })).json();
    expect(inv.days[0].free).toBe(200);
    expect(inv.registration).toBeNull();
    const put = await ctx.app.inject({
      method: 'PUT', url: `/v1/public/invites/${ben!.invite_token}/registration`, payload: registrationBody(ev.day2, 1),
    });
    expect(put.statusCode).toBe(201);
    inv = (await ctx.app.inject({ method: 'GET', url: `/v1/public/invites/${ben!.invite_token}` })).json();
    expect(inv.days.map((d: { free: number }) => d.free)).toEqual([200, 199]);
    // Direct day change frees the old day too
    const move = await ctx.app.inject({
      method: 'PUT', url: `/v1/public/invites/${ben!.invite_token}/registration`, payload: registrationBody(ev.day1, 1),
    });
    expect(move.statusCode).toBe(200);
    inv = (await ctx.app.inject({ method: 'GET', url: `/v1/public/invites/${ben!.invite_token}` })).json();
    expect(inv.days.map((d: { free: number }) => d.free)).toEqual([199, 200]);
  });

  it('T-13 registration_open = false -> 409 registration_closed', async () => {
    await ctx.app.inject({ method: 'PATCH', url: `/v1/admin/events/${ev.eventId}`, headers: auth(ctx.adminKey), payload: { registration_open: false } });
    const [david] = (await tokensOf(ctx.db, ev.eventId)).filter((g) => g.email === 'david@example.com');
    const res = await ctx.app.inject({
      method: 'PUT', url: `/v1/public/invites/${david!.invite_token}/registration`, payload: registrationBody(ev.day1, 1),
    });
    expect(res.statusCode).toBe(409);
    expect(res.json().error.code).toBe('registration_closed');
    await ctx.app.inject({ method: 'PATCH', url: `/v1/admin/events/${ev.eventId}`, headers: auth(ctx.adminKey), payload: { registration_open: true } });
  });

  it('T-14 registrations.csv: columns, BOM, no tokens, formula injection guarded', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: `/v1/admin/events/${ev.eventId}/export/registrations.csv`, headers: auth(ctx.adminKey) });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^text\/csv/);
    expect(res.headers['cache-control']).toBe('no-store');
    expect(res.body.charCodeAt(0)).toBe(0xfeff);
    const lines = res.body.slice(1).split('\r\n');
    expect(lines[0]).toBe('external_id;email;first_name;last_name;company;job_title;segment;day;party_size;registration_status;registered_at;checked_in;checked_in_at;checked_in_party_size');
    expect(res.body).toContain("'=1+1");
    expect(res.body).toContain('"Muster; AG"');
    for (const g of await tokensOf(ctx.db, ev.eventId)) {
      expect(res.body).not.toContain(g.invite_token);
      expect(res.body).not.toContain(g.invite_code);
    }
    const parsed = parseCsv(res.body);
    const ben = parsed.rows.find((r) => r.email === 'ben@example.com')!;
    expect(ben).toMatchObject({ day: '2027-02-24', party_size: '1', registration_status: 'confirmed', checked_in: 'no' });
    expect(ben.registered_at).toMatch(/^2\d{3}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\+0[12]:00$/);
    expect(parsed.rows.find((r) => r.email === 'anna@example.com')!.registration_status).toBe('not_registered');
  });

  it('links.csv has link and formatted code per guest', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: `/v1/admin/events/${ev.eventId}/export/links.csv`, headers: auth(ctx.adminKey) });
    const parsed = parseCsv(res.body);
    expect(parsed.headers).toEqual(['external_id', 'email', 'invite_link', 'invite_code']);
    expect(parsed.rows).toHaveLength(5);
    expect(parsed.rows[0]!.invite_link).toMatch(/^https:\/\/pass\.example\.org\/i\/[0-9A-Z]{26}$/);
    expect(parsed.rows[0]!.invite_code).toMatch(/^[2-9A-HJKMNP-Z]{4}-[2-9A-HJKMNP-Z]{4}$/);
  });

  it('changes feed lists guest and registration events in order', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: `/v1/admin/events/${ev.eventId}/changes?after_seq=0&limit=500`, headers: auth(ctx.adminKey) });
    const b = res.json();
    const types = b.items.map((i: { type: string }) => i.type);
    expect(types.filter((t: string) => t === 'guest.created')).toHaveLength(5);
    expect(types).toContain('registration.confirmed');
    expect(types).toContain('registration.cancelled');
    expect(b.next_after_seq).toBe(b.items[b.items.length - 1].seq);
    const page2 = (await ctx.app.inject({ method: 'GET', url: `/v1/admin/events/${ev.eventId}/changes?after_seq=${b.next_after_seq}`, headers: auth(ctx.adminKey) })).json();
    expect(page2).toEqual({ items: [], next_after_seq: b.next_after_seq });
  });

  it('paged lists with cursor return every guest exactly once', async () => {
    const seen: string[] = [];
    let cursor: string | null = null;
    do {
      const url: string = `/v1/admin/events/${ev.eventId}/guests?limit=2${cursor ? `&cursor=${cursor}` : ''}`;
      const page = (await ctx.app.inject({ method: 'GET', url, headers: auth(ctx.adminKey) })).json();
      seen.push(...page.items.map((g: { id: string }) => g.id));
      cursor = page.next_cursor;
    } while (cursor);
    expect(seen).toHaveLength(5);
    expect(new Set(seen).size).toBe(5);
  });

  it('admin API rejects missing keys, wrong keys and wrong scopes', async () => {
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/admin/events/${ev.eventId}/guests` })).statusCode).toBe(401);
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/admin/events/${ev.eventId}/guests`, headers: auth('ek_live_wrong') })).statusCode).toBe(401);
    const { newApiKey, sha256Hex } = await import('../src/lib/tokens.js');
    const key = newApiKey();
    await ctx.db.query(`INSERT INTO api_keys (id, name, key_hash, scopes) VALUES (gen_random_uuid(), 'ro', $1, '{guests:read}')`, [sha256Hex(key)]);
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/admin/events/${ev.eventId}/guests`, headers: auth(key) })).statusCode).toBe(200);
    const denied = await ctx.app.inject({ method: 'GET', url: `/v1/admin/events/${ev.eventId}/export/links.csv`, headers: auth(key) });
    expect(denied.statusCode).toBe(403);
    expect(denied.json().error.code).toBe('forbidden');
  });

  it('audit log never contains tokens or emails', async () => {
    const { rows } = await ctx.db.query('SELECT detail::text AS d FROM audit_log WHERE detail IS NOT NULL');
    const all = rows.map((r) => r.d).join('\n');
    expect(all).not.toMatch(/@example\.com/);
    for (const g of await tokensOf(ctx.db, ev.eventId)) expect(all).not.toContain(g.invite_token);
  });

  it('purge of one guest and of the event leaves counts only', async () => {
    const one = await ctx.app.inject({
      method: 'POST', url: `/v1/admin/events/${ev.eventId}/purge`, headers: auth(ctx.adminKey),
      payload: { confirm_slug: ev.slug, guest: { email: 'clara@example.com' } },
    });
    expect(one.statusCode).toBe(200);
    expect(one.json().guests).toBe(1);
    const wrong = await ctx.app.inject({
      method: 'POST', url: `/v1/admin/events/${ev.eventId}/purge`, headers: auth(ctx.adminKey), payload: { confirm_slug: 'nope' },
    });
    expect(wrong.statusCode).toBe(400);
    const all = await ctx.app.inject({
      method: 'POST', url: `/v1/admin/events/${ev.eventId}/purge`, headers: auth(ctx.adminKey), payload: { confirm_slug: ev.slug },
    });
    expect(all.json()).toMatchObject({ guests: 4 });
    expect((await tokensOf(ctx.db, ev.eventId))).toHaveLength(0);
    const leftovers = await ctx.db.query(`SELECT count(*)::int AS n FROM outbox WHERE event_id = $1 AND payload <> '{}'::jsonb`, [ev.eventId]);
    expect(leftovers.rows[0].n).toBe(0);
    const audit = await ctx.db.query(`SELECT detail::text AS d FROM audit_log WHERE action = 'event.purge'`);
    expect(audit.rows[0].d).toContain('"guests": 4');
  });
});

describe.skipIf(!TEST_DB)('M1 capacity race (T-10, T-11)', () => {
  let ctx: TestCtx;
  beforeAll(async () => {
    // 10 ms pause between counting and inserting: without the row lock these tests overbook.
    ctx = await setupApp({}, { slowCapacityCheckMs: 10 });
  });
  afterAll(async () => {
    await ctx?.close();
  });

  it('T-10 one place left, two parallel requests: exactly one succeeds, one 409 day_full', async () => {
    const ev = await createEvent(ctx, { capacity: 1 });
    await importJson(ctx, ev.eventId, [{ email: 'a@example.com' }, { email: 'b@example.com' }]);
    const [a, b] = await tokensOf(ctx.db, ev.eventId);
    const results = await Promise.all(
      [a!, b!].map((g) => ctx.app.inject({ method: 'PUT', url: `/v1/public/invites/${g.invite_token}/registration`, payload: registrationBody(ev.day1) })),
    );
    const codes = results.map((r) => r.statusCode).sort();
    expect(codes).toEqual([201, 409]);
    expect(results.find((r) => r.statusCode === 409)!.json().error.code).toBe('day_full');
  });

  it('T-11 300 parallel registrations on 200 places: headcount never exceeds 200', async () => {
    const ev = await createEvent(ctx, { capacity: 200, companions_max: 1 });
    const guests = Array.from({ length: 300 }, (_, i) => ({ email: `load${i}@example.com` }));
    await importJson(ctx, ev.eventId, guests);
    const tokens = await tokensOf(ctx.db, ev.eventId);
    const results = await Promise.all(
      tokens.map((g, i) =>
        ctx.app.inject({
          method: 'PUT', url: `/v1/public/invites/${g.invite_token}/registration`,
          payload: { ...registrationBody(ev.day1, (i % 3) + 1 > 2 ? 2 : (i % 3) + 1), consent: { accepted: true, privacy_version: '2026-12-01' } },
        }),
      ),
    );
    const ok = results.filter((r) => r.statusCode === 201);
    const full = results.filter((r) => r.statusCode === 409);
    expect(ok.length + full.length).toBe(300);
    const { rows: [sum] } = await ctx.db.query<{ n: number }>(
      `SELECT COALESCE(sum(party_size),0)::int AS n FROM registrations WHERE event_day_id = $1 AND status = 'confirmed'`, [ev.day1]);
    expect(sum!.n).toBeLessThanOrEqual(200);
    expect(sum!.n).toBeGreaterThanOrEqual(199); // filled up, at most one place left over by a party of 2
    const okHeadcount = ok.reduce((acc, r) => acc + (r.json().party_size as number), 0);
    expect(okHeadcount).toBe(sum!.n);
  }, 60_000);
});
