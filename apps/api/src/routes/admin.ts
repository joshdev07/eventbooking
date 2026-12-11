/**
 * Admin / adapter API (briefing 4.6): Bearer API key with scopes. Keys bound to an event
 * can only touch that event. Responses carry Cache-Control: no-store (set in app.ts).
 */
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { z } from 'zod';
import { GuestImportRequest } from '@event-pass/schema';
import { assertUuid, requireScope } from '../lib/auth.js';
import { csvSeparator, parseCsv } from '../lib/csv.js';
import { applyColumns, parseColumnMap, readCsvTable, suggestColumns } from '../lib/importColumns.js';
import { ApiError, errors } from '../lib/errors.js';
import { createEvent, getEventById, setStaffPin, updateEvent, upsertDay, type Actor, type EventRow } from '../services/events.js';
import {
  ADMIN_GUEST_PAGE_MAX,
  adminGuestList,
  eventSummary,
  guestInviteLink,
  listAdminEvents,
} from '../services/adminPortal.js';
import { linksCsv, registrationsCsv } from '../services/exports.js';
import { importGuests } from '../services/guests.js';
import { deleteConfirmMatches, deleteConfirmText, deleteEvent, purgeEvent, purgeGuest } from '../services/purge.js';

type EventParams = { event_id: string };

const actorOf = (req: FastifyRequest): Actor =>
  req.admin ? { actorType: 'admin', actorId: req.admin.userId } : { actorType: 'api_key', actorId: req.apiKey?.id ?? null };

async function loadEvent(req: FastifyRequest<{ Params: EventParams }>): Promise<EventRow> {
  assertUuid(req.params.event_id, 'event');
  const ev = await getEventById(req.server.db, req.params.event_id);
  if (!ev) throw errors.notFound('Event not found.');
  return ev;
}

function eventView(e: EventRow) {
  return {
    ...e,
    qr_released_at: e.qr_released_at ? e.qr_released_at.toISOString() : null,
    created_at: e.created_at.toISOString(),
    updated_at: e.updated_at.toISOString(),
  };
}

// ---- keyset pagination: cursor = base64url(JSON [timestamp, id])
// The timestamp is PostgreSQL's own text form (microsecond precision); a JS Date would cut it to ms.
function encodeCursor(ts: string, id: string): string {
  return Buffer.from(JSON.stringify([ts, id])).toString('base64url');
}

function page<T extends { cursor_ts: string; id: string }>(rows: T[], limit: number) {
  const items = rows.map(({ cursor_ts: _c, ...rest }) => rest);
  const last = rows[rows.length - 1];
  return { items, next_cursor: rows.length === limit && last ? encodeCursor(last.cursor_ts, last.id) : null };
}
function decodeCursor(cursor: string | undefined): [string, string] | null {
  if (!cursor) return null;
  try {
    const v = JSON.parse(Buffer.from(cursor, 'base64url').toString('utf8'));
    if (Array.isArray(v) && typeof v[0] === 'string' && typeof v[1] === 'string' && /^\d{4}-\d{2}-\d{2}[ T]/.test(v[0])) return [v[0], v[1]];
  } catch {
    /* fall through */
  }
  throw new ApiError(400, 'validation_failed', 'Invalid cursor.');
}

const ListQuery = z.object({
  updated_since: z.string().datetime({ offset: true }).optional(),
  since: z.string().datetime({ offset: true }).optional(),
  cursor: z.string().max(200).optional(),
  limit: z.coerce.number().int().min(1).max(500).default(500),
});

function csvReply(reply: import('fastify').FastifyReply, filename: string, body: string) {
  return reply
    .header('Content-Type', 'text/csv; charset=utf-8')
    .header('Content-Disposition', `attachment; filename="${filename}"`)
    .send(body);
}

/** Optional CSV separator for exports: `semicolon` (default) or `comma`. */
const SepQuery = z.object({ sep: z.enum(['semicolon', 'comma']).optional() }).passthrough();

export async function adminRoutes(app: FastifyInstance): Promise<void> {
  // CSV bodies for the import endpoint arrive as text.
  app.addContentTypeParser(['text/csv', 'text/plain'], { parseAs: 'string' }, (_req, body, done) => done(null, body));

  // ---- read models for the web admin portal (any valid key; event-bound keys see their event only)

  app.get('/v1/admin/me', { preHandler: requireScope() }, async (req) => ({
    scopes: req.apiKey!.scopes,
    event_id: req.apiKey!.eventId,
  }));

  app.get('/v1/admin/events', { preHandler: requireScope() }, async (req) => listAdminEvents(app.db, req.apiKey!.eventId));

  app.get<{ Params: EventParams }>('/v1/admin/events/:event_id', { preHandler: requireScope() }, async (req) => {
    const ev = await loadEvent(req);
    return { event: eventView(ev), ...(await eventSummary(app.db, ev.id)) };
  });

  app.get<{ Params: EventParams; Querystring: Record<string, string> }>(
    '/v1/admin/events/:event_id/guest-list',
    { preHandler: requireScope('guests:read') },
    async (req) => {
      const ev = await loadEvent(req);
      const q = z.object({
        q: z.string().max(100).optional(),
        event_day_id: z.string().uuid().optional(),
        status: z.enum(['not_registered', 'confirmed', 'cancelled', 'checked_in']).optional(),
        limit: z.coerce.number().int().min(1).max(ADMIN_GUEST_PAGE_MAX).optional(),
        cursor: z.string().max(1000).optional(),
      }).parse(req.query);
      return adminGuestList(app.db, ev.id, { q: q.q, dayId: q.event_day_id, status: q.status, limit: q.limit, cursor: q.cursor });
    },
  );

  app.get<{ Params: EventParams & { guest_id: string } }>(
    '/v1/admin/events/:event_id/guests/:guest_id/link',
    { preHandler: requireScope('links:read') },
    async (req) => {
      const ev = await loadEvent(req);
      assertUuid(req.params.guest_id, 'guest');
      return guestInviteLink(app.db, ev.id, req.params.guest_id, app.config.appOrigin, actorOf(req));
    },
  );

  app.post('/v1/admin/events', { preHandler: requireScope('events:write') }, async (req, reply) => {
    if (req.apiKey?.eventId) throw errors.forbidden('An event-bound key cannot create events.');
    const ev = await createEvent(app.db, req.body, actorOf(req));
    return reply.code(201).send(eventView(ev));
  });

  app.patch<{ Params: EventParams }>('/v1/admin/events/:event_id', { preHandler: requireScope('events:write') }, async (req) => {
    const ev = await loadEvent(req);
    return eventView(await updateEvent(app.db, ev.id, req.body, actorOf(req)));
  });

  app.put<{ Params: EventParams & { day: string } }>(
    '/v1/admin/events/:event_id/days/:day',
    { preHandler: requireScope('events:write') },
    async (req) => {
      const ev = await loadEvent(req);
      const d = await upsertDay(app.db, ev.id, req.params.day, req.body ?? {}, actorOf(req));
      const { rows: [b] } = await app.db.query<{ booked: number }>(
        `SELECT COALESCE(sum(party_size),0)::int AS booked FROM registrations WHERE event_day_id = $1 AND status = 'confirmed'`, [d.id]);
      const free = Math.max(0, d.capacity - (b?.booked ?? 0));
      return { event_day_id: d.id, day: d.day, label: d.label, capacity: d.capacity, free,
        open: ev.registration_open && !d.registration_closed && free > 0 };
    },
  );

  // Step 1 of the portal import: the file's columns, a few rows and a suggested mapping. Saves nothing.
  // Literal colon in the path is escaped as '::' for Fastify.
  app.post<{ Params: EventParams }>(
    '/v1/admin/events/:event_id/guests::preview',
    { preHandler: requireScope('guests:write') },
    async (req) => {
      await loadEvent(req);
      if (typeof req.body !== 'string') throw new ApiError(400, 'validation_failed', 'Send the CSV file as text/csv.');
      const table = readCsvTable(req.body);
      if (table.headers.every((h) => h === '')) throw new ApiError(400, 'validation_failed', 'The file has no header line.');
      return {
        headers: table.headers,
        rows_total: table.records.length,
        sample: table.records.slice(0, 3).map((r) => table.headers.map((_, i) => (r[i] ?? '').trim())),
        suggested: suggestColumns(table.headers),
      };
    },
  );

  app.post<{ Params: EventParams; Querystring: { dry_run?: string; filename?: string; columns?: string } }>(
    '/v1/admin/events/:event_id/guests::import',
    { preHandler: requireScope('guests:write') },
    async (req) => {
      const ev = await loadEvent(req);
      if (typeof req.body === 'string') {
        let rows: Record<string, string>[];
        if (req.query.columns) {
          // Columns chosen by the admin (any header names).
          const table = readCsvTable(req.body);
          rows = applyColumns(table.records, parseColumnMap(req.query.columns, table.headers.length));
        } else {
          // Without a mapping the header names must be the field names (CLI, sample file).
          const parsed = parseCsv(req.body);
          if (!parsed.headers.includes('email')) throw new ApiError(400, 'validation_failed', 'CSV needs an "email" column.');
          rows = parsed.rows;
        }
        return importGuests(app.db, ev.id, rows, {
          dryRun: req.query.dry_run === 'true' || req.query.dry_run === '1',
          source: 'csv',
          filename: req.query.filename?.slice(0, 200) ?? null,
          actor: actorOf(req),
        });
      }
      const body = GuestImportRequest.parse(req.body);
      return importGuests(app.db, ev.id, body.guests, { dryRun: body.dry_run, source: 'api', actor: actorOf(req) });
    },
  );

  app.get<{ Params: EventParams; Querystring: Record<string, string> }>(
    '/v1/admin/events/:event_id/guests',
    { preHandler: requireScope('guests:read') },
    async (req) => {
      const ev = await loadEvent(req);
      const q = ListQuery.parse(req.query);
      const cur = decodeCursor(q.cursor);
      const { rows } = await app.db.query<{ cursor_ts: string; id: string }>(
        `SELECT id, external_id, email::text AS email, first_name, last_name, company, job_title, locale, segment,
                to_char(preferred_day, 'YYYY-MM-DD') AS preferred_day, source, created_at, updated_at, updated_at::text AS cursor_ts
         FROM guests
         WHERE event_id = $1 AND deleted_at IS NULL
           AND ($2::timestamptz IS NULL OR updated_at >= $2)
           AND ($3::timestamptz IS NULL OR (updated_at, id) > ($3::timestamptz, $4::uuid))
         ORDER BY updated_at, id LIMIT $5`,
        [ev.id, q.updated_since ?? null, cur?.[0] ?? null, cur?.[1] ?? null, q.limit],
      );
      return page(rows, q.limit);
    },
  );

  app.get<{ Params: EventParams; Querystring: Record<string, string> }>(
    '/v1/admin/events/:event_id/registrations',
    { preHandler: requireScope('guests:read') },
    async (req) => {
      const ev = await loadEvent(req);
      const q = ListQuery.parse(req.query);
      const cur = decodeCursor(q.cursor);
      const { rows } = await app.db.query<{ cursor_ts: string; id: string }>(
        `SELECT r.id, r.guest_id, g.external_id, to_char(d.day, 'YYYY-MM-DD') AS day, r.party_size, r.status,
                r.consent_at, r.privacy_version, r.created_at, r.updated_at, r.cancelled_at, r.updated_at::text AS cursor_ts
         FROM registrations r JOIN guests g ON g.id = r.guest_id JOIN event_days d ON d.id = r.event_day_id
         WHERE g.event_id = $1
           AND ($2::timestamptz IS NULL OR r.updated_at >= $2)
           AND ($3::timestamptz IS NULL OR (r.updated_at, r.id) > ($3::timestamptz, $4::uuid))
         ORDER BY r.updated_at, r.id LIMIT $5`,
        [ev.id, q.updated_since ?? null, cur?.[0] ?? null, cur?.[1] ?? null, q.limit],
      );
      return page(rows, q.limit);
    },
  );

  app.get<{ Params: EventParams; Querystring: Record<string, string> }>(
    '/v1/admin/events/:event_id/checkins',
    { preHandler: requireScope('checkins:read') },
    async (req) => {
      const ev = await loadEvent(req);
      const q = ListQuery.parse(req.query);
      const cur = decodeCursor(q.cursor);
      const { rows } = await app.db.query<{ cursor_ts: string; id: string }>(
        `SELECT c.id, c.registration_id, g.external_id, to_char(d.day, 'YYYY-MM-DD') AS day, c.party_size, c.method,
                c.scanned_at, c.undone_at, c.undone_reason, c.scanned_at::text AS cursor_ts
         FROM checkins c JOIN event_days d ON d.id = c.event_day_id
         JOIN registrations r ON r.id = c.registration_id JOIN guests g ON g.id = r.guest_id
         WHERE d.event_id = $1
           AND ($2::timestamptz IS NULL OR c.scanned_at >= $2 OR c.undone_at >= $2)
           AND ($3::timestamptz IS NULL OR (c.scanned_at, c.id) > ($3::timestamptz, $4::uuid))
         ORDER BY c.scanned_at, c.id LIMIT $5`,
        [ev.id, q.since ?? null, cur?.[0] ?? null, cur?.[1] ?? null, q.limit],
      );
      return page(rows, q.limit);
    },
  );

  app.get<{ Params: EventParams; Querystring: Record<string, string> }>(
    '/v1/admin/events/:event_id/changes',
    { preHandler: requireScope('guests:read') },
    async (req) => {
      const ev = await loadEvent(req);
      const q = z.object({
        after_seq: z.coerce.number().int().min(0).default(0),
        limit: z.coerce.number().int().min(1).max(500).default(100),
      }).parse(req.query);
      const { rows } = await app.db.query<{ seq: number; type: string; object_id: string; created_at: Date; payload: unknown }>(
        `SELECT seq, type, object_id, created_at, payload FROM outbox
         WHERE event_id = $1 AND seq > $2 ORDER BY seq LIMIT $3`,
        [ev.id, q.after_seq, q.limit],
      );
      return {
        items: rows.map((r) => ({ ...r, created_at: r.created_at.toISOString() })),
        next_after_seq: rows.length ? rows[rows.length - 1]!.seq : q.after_seq,
      };
    },
  );

  app.get<{ Params: EventParams }>(
    '/v1/admin/events/:event_id/export/registrations.csv',
    { preHandler: requireScope('exports:read') },
    async (req, reply) => {
      const ev = await loadEvent(req);
      const { sep } = SepQuery.parse(req.query);
      return csvReply(reply, `registrations-${ev.slug}.csv`, await registrationsCsv(app.db, ev.id, ev.timezone, csvSeparator(sep)));
    },
  );

  app.get<{ Params: EventParams }>(
    '/v1/admin/events/:event_id/export/links.csv',
    { preHandler: requireScope('links:read') },
    async (req, reply) => {
      const ev = await loadEvent(req);
      const { sep } = SepQuery.parse(req.query);
      return csvReply(reply, `links-${ev.slug}.csv`, await linksCsv(app.db, ev.id, app.config.appOrigin, csvSeparator(sep)));
    },
  );

  app.post<{ Params: EventParams }>(
    '/v1/admin/events/:event_id/staff-access',
    { preHandler: requireScope('events:write') },
    async (req) => {
      const ev = await loadEvent(req);
      const body = z.object({ label: z.string().min(1).max(100), pin: z.string() }).parse(req.body);
      return setStaffPin(app.db, ev.id, body.label, body.pin, actorOf(req));
    },
  );

  // Delete an event with everything in it (D17). Signed-in portal admins, or API keys with
  // purge:write (never a plain integration key). The typed text must match on the server too.
  app.post<{ Params: EventParams }>(
    '/v1/admin/events/:event_id/delete',
    { preHandler: requireScope('events:write') },
    async (req) => {
      if (!req.admin && !req.apiKey?.scopes.includes('purge:write')) {
        throw errors.forbidden('Deleting an event needs a signed-in admin or the scope purge:write.');
      }
      const ev = await loadEvent(req);
      const body = z.object({ confirm: z.string().max(300) }).parse(req.body);
      if (!deleteConfirmMatches(body.confirm, ev.name)) {
        throw new ApiError(400, 'validation_failed', `Type "${deleteConfirmText(ev.name)}" to delete this event.`);
      }
      return { deleted: true, counts: await deleteEvent(app.db, ev.id, actorOf(req)) };
    },
  );

  app.post<{ Params: EventParams }>(
    '/v1/admin/events/:event_id/purge',
    { preHandler: requireScope('purge:write') },
    async (req) => {
      const ev = await loadEvent(req);
      const body = z.object({
        confirm_slug: z.string(),
        guest: z.object({ external_id: z.string().optional(), email: z.string().email().optional() }).optional(),
      }).parse(req.body);
      if (body.confirm_slug !== ev.slug) throw new ApiError(400, 'validation_failed', 'confirm_slug does not match the event.');
      return body.guest ? purgeGuest(app.db, ev.id, body.guest, actorOf(req)) : purgeEvent(app.db, ev.id, actorOf(req));
    },
  );
}
