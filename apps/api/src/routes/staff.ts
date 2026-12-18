/**
 * Door team endpoints (briefing 4.6). Bearer staff session token from /v1/staff/login.
 * Responses carry Cache-Control: no-store (app.ts). Only door data is returned:
 * name, company, party size, status.
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { StaffLoginRequest } from '@event-pass/schema';
import { assertUuid } from '../lib/auth.js';
import { csvSeparator, toCsv } from '../lib/csv.js';
import { errors } from '../lib/errors.js';
import { senderLimits } from '../lib/rateLimit.js';
import { isoInZone } from '../lib/time.js';
import { getEventById } from '../services/events.js';
import {
  checkInByQr,
  checkInManual,
  dayListRows,
  findStaffSession,
  GUEST_PAGE_MAX,
  listStaffEvents,
  overview,
  searchGuests,
  staffLogin,
  staffLogout,
  undoCheckin,
  type StaffPrincipal,
} from '../services/staff.js';

declare module 'fastify' {
  interface FastifyRequest {
    staff?: StaffPrincipal;
  }
}

const MINUTE = 60_000;

async function requireStaff(req: FastifyRequest): Promise<void> {
  const h = req.headers.authorization;
  const token = h?.startsWith('Bearer ') ? h.slice(7).trim() : '';
  if (!token) throw errors.unauthorized();
  const staff = await findStaffSession(req.server.db, token);
  if (!staff) throw errors.unauthorized();
  req.staff = staff;
}

export async function staffRoutes(app: FastifyInstance): Promise<void> {
  const timezoneOf = async (staff: StaffPrincipal) => (await getEventById(app.db, staff.eventId))?.timezone ?? 'Europe/Berlin';

  // Event picker before the PIN screen (no auth; names and dates only).
  app.get('/v1/staff/events', async (req) => {
    app.rateLimiter.enforce(senderLimits(req, 'staff-events', 30, MINUTE));
    return listStaffEvents(app.db);
  });

  app.post('/v1/staff/login', async (req) => {
    // IP limit on top of the per-access lockout (4.5).
    app.rateLimiter.enforce(senderLimits(req, 'staff-login', 20, MINUTE));
    const body = StaffLoginRequest.parse(req.body);
    return staffLogin(app.db, body);
  });

  app.post('/v1/staff/logout', { preHandler: requireStaff }, async (req, reply) => {
    await staffLogout(app.db, req.staff!);
    return reply.code(204).send();
  });

  app.post('/v1/staff/scan', { preHandler: requireStaff }, async (req) => {
    app.rateLimiter.enforce([{ key: `scan:${req.staff!.sessionId}`, limit: app.config.rateLimits.scanPerSessionPerSecond, windowMs: 1000 }]);
    const body = z.object({ event_day_id: z.string().uuid(), qr_text: z.string().max(500) }).parse(req.body);
    return checkInByQr(app.db, req.staff!, body.event_day_id, body.qr_text, app.config.appOrigin, await timezoneOf(req.staff!));
  });

  app.post('/v1/staff/checkins', { preHandler: requireStaff }, async (req) => {
    const body = z.object({
      registration_id: z.string().uuid(),
      method: z.literal('manual'),
      event_day_id: z.string().uuid().optional(),
    }).parse(req.body);
    return checkInManual(app.db, req.staff!, body.registration_id, body.event_day_id, await timezoneOf(req.staff!));
  });

  app.post<{ Params: { checkin_id: string } }>('/v1/staff/checkins/:checkin_id/undo', { preHandler: requireStaff }, async (req) => {
    assertUuid(req.params.checkin_id, 'check-in');
    const body = z.object({ reason: z.string().max(200).optional() }).parse(req.body ?? {});
    return undoCheckin(app.db, req.staff!, req.params.checkin_id, body.reason);
  });

  app.get<{ Querystring: Record<string, string> }>('/v1/staff/guests', { preHandler: requireStaff }, async (req) => {
    const q = z.object({
      event_day_id: z.string().uuid(),
      q: z.string().max(100).optional(),
      limit: z.coerce.number().int().min(1).max(GUEST_PAGE_MAX).optional(),
      cursor: z.string().max(500).optional(),
    }).parse(req.query);
    return searchGuests(app.db, req.staff!, q.event_day_id, q.q, { limit: q.limit, cursor: q.cursor });
  });

  app.get<{ Querystring: Record<string, string> }>('/v1/staff/overview', { preHandler: requireStaff }, async (req) => {
    const q = z.object({ event_day_id: z.string().uuid() }).parse(req.query);
    return overview(app.db, req.staff!, q.event_day_id);
  });

  app.get<{ Querystring: Record<string, string> }>('/v1/staff/export/day.csv', { preHandler: requireStaff }, async (req, reply) => {
    const q = z.object({ event_day_id: z.string().uuid(), sep: z.enum(['semicolon', 'comma']).optional() }).parse(req.query);
    const tz = await timezoneOf(req.staff!);
    const { day, rows } = await dayListRows(app.db, req.staff!, q.event_day_id);
    const csv = toCsv(
      ['last_name', 'first_name', 'company', 'party_size', 'checked_in', 'checked_in_at'],
      rows.map((r) => [r.last_name, r.first_name, r.company, r.party_size, r.checked_in_at ? 'yes' : 'no',
        r.checked_in_at ? isoInZone(r.checked_in_at, tz) : '']),
      csvSeparator(q.sep),
    );
    return reply
      .header('Content-Type', 'text/csv; charset=utf-8')
      .header('Content-Disposition', `attachment; filename="day-${day.day}.csv"`)
      .send(csv);
  });
}
