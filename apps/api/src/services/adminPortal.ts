/**
 * Read models for the web admin portal (/admin in the app). Everything the portal changes goes
 * through the existing admin endpoints (PATCH event, PUT day, import, staff PIN), so the rules
 * and the audit log are the same as for the CLI and the API.
 */
import type { Queryable } from '../db.js';
import { writeAudit } from '../lib/audit.js';
import { ApiError } from '../lib/errors.js';
import { formatInviteCode } from '@event-pass/schema/constants';
import type { Actor } from './events.js';

export interface AdminEventListItem {
  id: string;
  slug: string;
  name: string;
  location_text: string | null;
  first_day: string | null;
  last_day: string | null;
  registration_open: boolean;
  qr_released_at: string | null;
}

/** Events the key may see (a key bound to an event sees only that one), newest days first. */
export async function listAdminEvents(db: Queryable, boundEventId: string | null): Promise<{ items: AdminEventListItem[] }> {
  const { rows } = await db.query<Omit<AdminEventListItem, 'qr_released_at'> & { qr_released_at: Date | null }>(
    `SELECT e.id, e.slug, e.name, e.location_text, e.registration_open, e.qr_released_at,
            to_char(min(d.day), 'YYYY-MM-DD') AS first_day, to_char(max(d.day), 'YYYY-MM-DD') AS last_day
     FROM events e LEFT JOIN event_days d ON d.event_id = e.id
     WHERE ($1::uuid IS NULL OR e.id = $1)
     GROUP BY e.id
     ORDER BY max(d.day) DESC NULLS LAST, e.name
     LIMIT 200`,
    [boundEventId],
  );
  return { items: rows.map((r) => ({ ...r, qr_released_at: r.qr_released_at ? r.qr_released_at.toISOString() : null })) };
}

export interface AdminDaySummary {
  event_day_id: string;
  day: string;
  label: string | null;
  capacity: number;
  registration_closed: boolean;
  doors_open: string | null;
  doors_close: string | null;
  registrations: number;
  registered_headcount: number;
  checked_in_headcount: number;
  free: number;
}

/** Counts per day, guest totals and door access for the event dashboard. No personal data. */
export async function eventSummary(db: Queryable, eventId: string) {
  const days = await db.query<AdminDaySummary>(
    `SELECT d.id AS event_day_id, to_char(d.day, 'YYYY-MM-DD') AS day, d.label, d.capacity, d.registration_closed,
            to_char(d.doors_open, 'HH24:MI') AS doors_open, to_char(d.doors_close, 'HH24:MI') AS doors_close,
            COALESCE(r.registrations, 0)::int AS registrations,
            COALESCE(r.headcount, 0)::int AS registered_headcount,
            COALESCE(c.headcount, 0)::int AS checked_in_headcount,
            GREATEST(0, d.capacity - COALESCE(r.headcount, 0))::int AS free
     FROM event_days d
     LEFT JOIN LATERAL (
       SELECT count(*) AS registrations, sum(party_size) AS headcount
       FROM registrations WHERE event_day_id = d.id AND status = 'confirmed'
     ) r ON true
     LEFT JOIN LATERAL (
       SELECT sum(party_size) AS headcount FROM checkins WHERE event_day_id = d.id AND undone_at IS NULL
     ) c ON true
     WHERE d.event_id = $1
     ORDER BY d.day`,
    [eventId],
  );
  const guests = await db.query<{ total: number; registered: number }>(
    `SELECT count(*)::int AS total,
            count(*) FILTER (WHERE EXISTS (
              SELECT 1 FROM registrations r WHERE r.guest_id = g.id AND r.status = 'confirmed'))::int AS registered
     FROM guests g WHERE g.event_id = $1 AND g.deleted_at IS NULL`,
    [eventId],
  );
  const access = await db.query<{ id: string; label: string; active: boolean; locked_until: Date | null; created_at: Date }>(
    `SELECT id, label, active, CASE WHEN locked_until > now() THEN locked_until END AS locked_until, created_at
     FROM staff_access WHERE event_id = $1 ORDER BY created_at`,
    [eventId],
  );
  return {
    days: days.rows,
    guests_total: guests.rows[0]?.total ?? 0,
    guests_registered: guests.rows[0]?.registered ?? 0,
    staff_access: access.rows.map((a) => ({
      id: a.id,
      label: a.label,
      active: a.active,
      locked_until: a.locked_until ? a.locked_until.toISOString() : null,
      created_at: a.created_at.toISOString(),
    })),
  };
}

// ---- guest list: keyset on (last name, first name, email, id), like the door search

export const ADMIN_GUEST_PAGE_DEFAULT = 50;
export const ADMIN_GUEST_PAGE_MAX = 100;

interface ListCursor { l: string; f: string; e: string; id: string }

function encodeCursor(c: ListCursor): string {
  return Buffer.from(JSON.stringify(c), 'utf8').toString('base64url');
}

function decodeCursor(raw: string): ListCursor {
  try {
    const c = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as ListCursor;
    if ([c.l, c.f, c.e, c.id].every((v) => typeof v === 'string') && /^[0-9a-f-]{36}$/i.test(c.id)) return c;
  } catch {
    /* fall through */
  }
  throw new ApiError(400, 'validation_failed', 'Invalid cursor.');
}

export type AdminGuestStatus = 'not_registered' | 'confirmed' | 'cancelled' | 'checked_in';

/**
 * Guests A-Z with their current registration (active one, else the latest cancelled one) and
 * check-in. Optional search (name, email, company, external id) and filters by day or status.
 */
export async function adminGuestList(
  db: Queryable,
  eventId: string,
  opts: { q?: string; dayId?: string; status?: AdminGuestStatus; limit?: number; cursor?: string },
) {
  const limit = opts.limit ?? ADMIN_GUEST_PAGE_DEFAULT;
  const term = opts.q?.trim() ?? '';
  if (term.length === 1) throw new ApiError(400, 'validation_failed', 'Search needs at least 2 characters.');
  const cursor = opts.cursor ? decodeCursor(opts.cursor) : null;

  const params: unknown[] = [eventId];
  const where: string[] = ['g.event_id = $1', 'g.deleted_at IS NULL'];
  if (term) {
    params.push(`%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
    const p = `$${params.length}`;
    where.push(`(coalesce(g.first_name,'') || ' ' || coalesce(g.last_name,'') ILIKE ${p}
      OR coalesce(g.last_name,'') || ' ' || coalesce(g.first_name,'') ILIKE ${p}
      OR g.email::text ILIKE ${p} OR coalesce(g.company,'') ILIKE ${p} OR coalesce(g.external_id,'') ILIKE ${p})`);
  }
  if (opts.dayId) {
    params.push(opts.dayId);
    where.push(`r.event_day_id = $${params.length}`);
  }
  if (opts.status === 'not_registered') where.push('r.id IS NULL');
  else if (opts.status === 'cancelled') where.push(`r.status = 'cancelled'`);
  else if (opts.status === 'confirmed') where.push(`r.status = 'confirmed' AND c.id IS NULL`);
  else if (opts.status === 'checked_in') where.push('c.id IS NOT NULL');
  if (cursor) {
    params.push(cursor.l, cursor.f, cursor.e, cursor.id);
    const n = params.length;
    where.push(`(coalesce(g.last_name,''), coalesce(g.first_name,''), g.email::text, g.id)
      > ($${n - 3}::text, $${n - 2}::text, $${n - 1}::text, $${n}::uuid)`);
  }
  params.push(limit + 1);

  const { rows } = await db.query<{
    guest_id: string; external_id: string | null; email: string; first_name: string | null; last_name: string | null;
    company: string | null; day: string | null; party_size: number | null; reg_status: string | null; checked_in_at: Date | null;
  }>(
    `SELECT g.id AS guest_id, g.external_id, g.email::text AS email, g.first_name, g.last_name, g.company,
            to_char(d.day, 'YYYY-MM-DD') AS day, r.party_size, r.status AS reg_status, c.scanned_at AS checked_in_at
     FROM guests g
     LEFT JOIN LATERAL (
       SELECT * FROM registrations r WHERE r.guest_id = g.id
       ORDER BY (r.status = 'confirmed') DESC, r.created_at DESC LIMIT 1
     ) r ON true
     LEFT JOIN event_days d ON d.id = r.event_day_id
     LEFT JOIN checkins c ON c.registration_id = r.id AND c.undone_at IS NULL
     WHERE ${where.join(' AND ')}
     ORDER BY coalesce(g.last_name,''), coalesce(g.first_name,''), g.email::text, g.id
     LIMIT $${params.length}`,
    params,
  );
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    next_cursor: rows.length > limit && last
      ? encodeCursor({ l: last.last_name ?? '', f: last.first_name ?? '', e: last.email, id: last.guest_id })
      : null,
    items: page.map((r) => ({
      guest_id: r.guest_id,
      external_id: r.external_id,
      email: r.email,
      first_name: r.first_name,
      last_name: r.last_name,
      company: r.company,
      day: r.day,
      party_size: r.party_size,
      status: (r.checked_in_at ? 'checked_in' : r.reg_status ?? 'not_registered') as AdminGuestStatus,
      checked_in_at: r.checked_in_at ? r.checked_in_at.toISOString() : null,
    })),
  };
}

/** One guest's personal link and code, e.g. when a guest lost the email. Audited: it is a credential. */
export async function guestInviteLink(db: Queryable, eventId: string, guestId: string, appOrigin: string, actor: Actor) {
  const { rows } = await db.query<{ invite_token: string; invite_code: string }>(
    'SELECT invite_token, invite_code FROM guests WHERE id = $1 AND event_id = $2 AND deleted_at IS NULL',
    [guestId, eventId],
  );
  const g = rows[0];
  if (!g) throw new ApiError(404, 'not_found', 'Guest not found.');
  await writeAudit(db, { ...actor, action: 'guest.link_viewed', objectType: 'guest', objectId: guestId });
  return { invite_link: `${appOrigin}/i/${g.invite_token}`, invite_code: formatInviteCode(g.invite_code) };
}
