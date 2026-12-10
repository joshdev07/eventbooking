/**
 * Client update 2026-12-10: column mapping on upload, email as the only import key (re-imports at
 * any time, no duplicates) and companions per guest, capped by the event.
 * Needs TEST_DATABASE_URL; the database is wiped.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { auth, createEvent, registrationBody, setupApp, TEST_DB, tokensOf, type TestCtx } from './helpers.js';

// A CRM export with its own (German) column names and order, plus a column we do not use.
const CRM_CSV = [
  'Kontakt-ID;Anrede;Vorname;Nachname;Firmenname;E-Mail;Begleitpersonen',
  'C-1;Frau;Anna;Muster;Beispiel GmbH;anna@example.com;2',
  'C-2;Herr;Ben;Probe;Muster AG;ben@example.com;',
  'C-3;Herr;Carl;Test;Demo SE;carl@example.com;9',
].join('\r\n');

const COLUMNS = { external_id: 0, first_name: 2, last_name: 3, company: 4, email: 5, companions: 6 };

describe.skipIf(!TEST_DB)('guest import: column mapping, email key, companions', () => {
  let ctx: TestCtx;
  let ev: Awaited<ReturnType<typeof createEvent>>;

  beforeAll(async () => {
    ctx = await setupApp();
    ev = await createEvent(ctx, { companions_max: 3 });
  });
  afterAll(async () => {
    await ctx?.close();
  });

  const post = (path: string, body: string) =>
    ctx.app.inject({
      method: 'POST', url: `/v1/admin/events/${ev.eventId}/${path}`,
      headers: { ...auth(ctx.adminKey), 'content-type': 'text/csv' }, payload: body,
    });
  const importMapped = (body: string, columns: object, dry = false) =>
    post(`guests:import?dry_run=${dry}&filename=crm.csv&columns=${encodeURIComponent(JSON.stringify(columns))}`, body);
  const guestByEmail = async (email: string) =>
    (await tokensOf(ctx.db, ev.eventId)).find((g) => g.email === email)!;
  const invite = async (email: string) =>
    (await ctx.app.inject({ method: 'GET', url: `/v1/public/invites/${(await guestByEmail(email)).invite_token}` })).json();

  it('preview lists the columns, three sample rows and a suggested mapping; saves nothing', async () => {
    const res = await post('guests:preview', CRM_CSV);
    expect(res.statusCode).toBe(200);
    const b = res.json();
    expect(b.headers).toEqual(['Kontakt-ID', 'Anrede', 'Vorname', 'Nachname', 'Firmenname', 'E-Mail', 'Begleitpersonen']);
    expect(b.rows_total).toBe(3);
    expect(b.sample[0]).toEqual(['C-1', 'Frau', 'Anna', 'Muster', 'Beispiel GmbH', 'anna@example.com', '2']);
    expect(b.suggested).toMatchObject({ email: 5, first_name: 2, last_name: 3, company: 4, companions: 6, external_id: 0, job_title: null });
    expect(await tokensOf(ctx.db, ev.eventId)).toHaveLength(0);
  });

  it('imports with the chosen columns; invalid companions value is reported per row', async () => {
    const res = await importMapped(CRM_CSV, COLUMNS);
    expect(res.statusCode).toBe(200);
    expect(res.json()).toMatchObject({ rows_total: 3, created: 2, rejected: 1, rejects: [{ row: 3, reason: 'invalid_field', field: 'companions' }] });
    const anna = await invite('anna@example.com');
    expect(anna.guest).toMatchObject({ first_name: 'Anna', last_name: 'Muster', company: 'Beispiel GmbH' });
  });

  it('companions: own value from the import, else the event value; capped by the event', async () => {
    expect((await invite('anna@example.com')).event.companions_max).toBe(2);
    expect((await invite('ben@example.com')).event.companions_max).toBe(3);
    // The event limit is the upper bound.
    await ctx.app.inject({ method: 'PATCH', url: `/v1/admin/events/${ev.eventId}`, headers: auth(ctx.adminKey), payload: { companions_max: 1 } });
    expect((await invite('anna@example.com')).event.companions_max).toBe(1);
    await ctx.app.inject({ method: 'PATCH', url: `/v1/admin/events/${ev.eventId}`, headers: auth(ctx.adminKey), payload: { companions_max: 3 } });

    const token = (await guestByEmail('anna@example.com')).invite_token;
    const tooMany = await ctx.app.inject({ method: 'PUT', url: `/v1/public/invites/${token}/registration`, payload: registrationBody(ev.day1, 4) });
    expect(tooMany.statusCode).toBe(422);
    expect(tooMany.json().error.code).toBe('party_size_invalid');
    const ok = await ctx.app.inject({ method: 'PUT', url: `/v1/public/invites/${token}/registration`, payload: registrationBody(ev.day1, 3) });
    expect(ok.statusCode).toBe(201);
  });

  it('re-import at any time: key is the email, no duplicates, links and bookings stay', async () => {
    // Registration closed and QR codes released: imports still work (no deadline).
    await ctx.app.inject({
      method: 'PATCH', url: `/v1/admin/events/${ev.eventId}`, headers: auth(ctx.adminKey),
      payload: { registration_open: false, qr_released_at: new Date().toISOString() },
    });
    const before = await tokensOf(ctx.db, ev.eventId);
    const again = [
      // Columns in another order, email in other case, new CRM ID: still the same guest.
      'Mail;Name;Vorname;ID',
      'ANNA@example.com;Muster;Anna;C-1-NEW',
      'ben@example.com;Probe;Ben;C-2',
      'dora@example.com;Late;Dora;C-4',
    ].join('\n');
    const res = await importMapped(again, { email: 0, last_name: 1, first_name: 2, external_id: 3 });
    expect(res.json()).toMatchObject({ created: 1, updated: 1, unchanged: 1, rejected: 0 });
    const after = await tokensOf(ctx.db, ev.eventId);
    expect(after).toHaveLength(3);
    for (const g of before) expect(after).toContainEqual(g); // same tokens and codes
    const { rows } = await ctx.db.query(
      `SELECT g.external_id, g.companions_max, count(r.id)::int AS bookings FROM guests g
       LEFT JOIN registrations r ON r.guest_id = g.id AND r.status = 'confirmed'
       WHERE g.event_id = $1 AND g.email = 'anna@example.com' GROUP BY g.id`, [ev.eventId]);
    // Companions not in this file: the stored value stays. The booking stays.
    expect(rows[0]).toEqual({ external_id: 'C-1-NEW', companions_max: 2, bookings: 1 });
  });

  it('an ID that belongs to another guest is rejected, not merged', async () => {
    const res = await importMapped('E-Mail;ID\nnew@example.com;C-2\n', { email: 0, external_id: 1 });
    expect(res.json()).toMatchObject({ created: 0, rejected: 1, rejects: [{ row: 1, reason: 'external_id_conflict' }] });
  });

  it('mapping errors: no email column, column out of range, bad JSON', async () => {
    for (const columns of ['{"first_name":0}', '{"email":12}', 'not-json']) {
      const res = await post(`guests:import?dry_run=true&columns=${encodeURIComponent(columns)}`, CRM_CSV);
      expect(res.statusCode).toBe(400);
      expect(res.json().error.code).toBe('validation_failed');
    }
  });
});
