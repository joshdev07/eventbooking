/**
 * Door team (briefing 3.2, 4.5): PIN login with lockout, check-in by QR or by hand, undo,
 * search, live overview. Check-in is race-safe through the partial unique index
 * checkins_one_active plus a lock on the day row for the door safeguard (capacity).
 */
import { verify as argon2Verify } from '@node-rs/argon2';
import { RATE_LIMITS, STAFF_SESSION_HOURS, ticketTokenFromQrText, type ScanResult } from '@event-pass/schema/constants';
import { withTransaction, type Db, type DbClient, type Queryable } from '../db.js';
import { writeAudit } from '../lib/audit.js';
import { ApiError } from '../lib/errors.js';
import { uuidv7 } from '../lib/ids.js';
import { writeOutbox } from '../lib/outbox.js';
import { newStaffSessionToken, sha256Hex } from '../lib/tokens.js';
import { localDate } from '../lib/time.js';
import { requireEventBySlug } from './events.js';
import { dayAvailability } from './registrations.js';

export interface StaffPrincipal {
  sessionId: string;
  staffAccessId: string;
  eventId: string;
}

// ---------------------------------------------------------------- login

export async function staffLogin(db: Db, input: { event_slug: string; pin: string; device_label?: string }) {
  const event = await requireEventBySlug(db, input.event_slug).catch(() => {
    throw new ApiError(401, 'unauthorized', 'PIN not valid.');
  });
  const lockMs = RATE_LIMITS.staffLockMinutes * 60_000;

  const result = await withTransaction(db, async (c) => {
    const { rows: accesses } = await c.query<{ id: string; pin_hash: string; failed_attempts: number; locked_until: Date | null }>(
      'SELECT id, pin_hash, failed_attempts, locked_until FROM staff_access WHERE event_id = $1 AND active ORDER BY created_at FOR UPDATE',
      [event.id],
    );
    const now = Date.now();
    let match: (typeof accesses)[number] | undefined;
    for (const a of accesses) {
      if (await argon2Verify(a.pin_hash, input.pin)) {
        match = a;
        break;
      }
    }

    if (match) {
      if (match.locked_until && match.locked_until.getTime() > now) {
        // T-19: even the correct PIN is refused while locked.
        return { kind: 'locked' as const, until: match.locked_until };
      }
      await c.query('UPDATE staff_access SET failed_attempts = 0, locked_until = NULL WHERE id = $1', [match.id]);
      const token = newStaffSessionToken();
      const sessionId = uuidv7();
      const expiresAt = new Date(now + STAFF_SESSION_HOURS * 3_600_000);
      await c.query(
        'INSERT INTO staff_sessions (id, staff_access_id, token_hash, device_label, expires_at) VALUES ($1,$2,$3,$4,$5)',
        [sessionId, match.id, sha256Hex(token), input.device_label?.slice(0, 100) ?? null, expiresAt],
      );
      await c.query('DELETE FROM staff_sessions WHERE staff_access_id = $1 AND expires_at < now()', [match.id]);
      await writeAudit(c, { actorType: 'staff', actorId: match.id, action: 'staff.login', objectType: 'staff_session', objectId: sessionId });
      return { kind: 'ok' as const, token, expiresAt };
    }

    // Wrong PIN: count a failure on every access of the event that is not locked yet;
    // the 5th failure locks it for 15 minutes.
    let lockedUntil: Date | null = null;
    for (const a of accesses) {
      if (a.locked_until && a.locked_until.getTime() > now) {
        lockedUntil = a.locked_until;
        continue;
      }
      const failures = a.failed_attempts + 1;
      if (failures >= RATE_LIMITS.staffLoginMaxFailures) {
        lockedUntil = new Date(now + lockMs);
        await c.query('UPDATE staff_access SET failed_attempts = 0, locked_until = $2 WHERE id = $1', [a.id, lockedUntil]);
        await writeAudit(c, { actorType: 'system', actorId: null, action: 'staff_access.locked', objectType: 'staff_access', objectId: a.id });
      } else {
        await c.query('UPDATE staff_access SET failed_attempts = $2 WHERE id = $1', [a.id, failures]);
      }
    }
    return { kind: 'wrong' as const, lockedUntil };
  });

  if (result.kind === 'locked' || (result.kind === 'wrong' && result.lockedUntil)) {
    const until = result.kind === 'locked' ? result.until : result.lockedUntil!;
    const wait = Math.max(1, Math.ceil((until.getTime() - Date.now()) / 1000));
    throw new ApiError(423, 'pin_locked', 'Too many wrong PINs. The team access is locked for a while.', undefined, { 'Retry-After': String(wait) });
  }
  if (result.kind === 'wrong') throw new ApiError(401, 'unauthorized', 'PIN not valid.');

  const days = await dayAvailability(db, event);
  return {
    token: result.token,
    expires_at: result.expiresAt.toISOString(),
    event: {
      slug: event.slug,
      name: event.name,
      location_text: event.location_text,
      timezone: event.timezone,
      theme: event.theme,
      today: localDate(new Date(), event.timezone),
    },
    days: days.map((d) => ({ event_day_id: d.event_day_id, day: d.day, label: d.label, capacity: d.capacity })),
  };
}

export async function findStaffSession(db: Queryable, token: string): Promise<StaffPrincipal | null> {
  const { rows } = await db.query<{ session_id: string; staff_access_id: string; event_id: string }>(
    `SELECT s.id AS session_id, a.id AS staff_access_id, a.event_id
     FROM staff_sessions s JOIN staff_access a ON a.id = s.staff_access_id
     WHERE s.token_hash = $1 AND s.expires_at > now() AND a.active`,
    [sha256Hex(token)],
  );
  const r = rows[0];
  return r ? { sessionId: r.session_id, staffAccessId: r.staff_access_id, eventId: r.event_id } : null;
}

export async function staffLogout(db: Db, staff: StaffPrincipal): Promise<void> {
  await db.query('DELETE FROM staff_sessions WHERE id = $1', [staff.sessionId]);
  await writeAudit(db, { actorType: 'staff', actorId: staff.staffAccessId, action: 'staff.logout', objectType: 'staff_session', objectId: staff.sessionId });
}

// ---------------------------------------------------------------- day helpers

interface DayRow {
  id: string;
  day: string;
  capacity: number;
}

export async function requireStaffDay(db: Queryable, staff: StaffPrincipal, eventDayId: string, lock = false): Promise<DayRow> {
  const { rows } = await db.query<DayRow>(
    `SELECT id, to_char(day, 'YYYY-MM-DD') AS day, capacity FROM event_days WHERE id = $1 AND event_id = $2 ${lock ? 'FOR UPDATE' : ''}`,
    [eventDayId, staff.eventId],
  );
  if (!rows[0]) throw new ApiError(404, 'not_found', 'Unknown event day.');
  return rows[0];
}

async function checkedInHeadcount(db: Queryable, eventDayId: string): Promise<number> {
  const { rows } = await db.query<{ n: number }>(
    'SELECT COALESCE(sum(party_size), 0)::int AS n FROM checkins WHERE event_day_id = $1 AND undone_at IS NULL',
    [eventDayId],
  );
  return rows[0]?.n ?? 0;
}

// ---------------------------------------------------------------- check-in

export interface CheckinResult {
  result: ScanResult;
  color: 'green' | 'red';
  message: string;
  checkin_id?: string;
  first_checkin_at?: string;
  valid_day?: string;
  guest?: { name: string; company: string | null };
  party_size?: number;
  day_counts?: { capacity: number; checked_in: number };
}

const red = (result: ScanResult, message: string, extra: Partial<CheckinResult> = {}): CheckinResult => ({ result, color: 'red', message, ...extra });

interface RegRow {
  id: string;
  status: 'confirmed' | 'cancelled';
  party_size: number;
  event_day_id: string;
  day: string;
  event_id: string;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  external_id: string | null;
}

const REG_SELECT = `SELECT r.id, r.status, r.party_size, r.event_day_id, to_char(d.day, 'YYYY-MM-DD') AS day, g.event_id,
                           g.first_name, g.last_name, g.company, g.external_id
                    FROM registrations r JOIN guests g ON g.id = r.guest_id JOIN event_days d ON d.id = r.event_day_id
                    WHERE g.deleted_at IS NULL`;

/**
 * Is the QR text one of ours? A full URL must point at our app origin (`/t/{token}`); a bare
 * token is accepted too (manual entry). Anything else is `invalid` (T-23).
 */
export function tokenFromQr(qrText: string, appOrigin: string): string | null {
  const text = qrText.trim();
  if (/^[a-z][a-z0-9+.-]*:\/\//i.test(text)) {
    try {
      const url = new URL(text);
      if (url.origin.toLowerCase() !== new URL(appOrigin).origin.toLowerCase()) return null;
      if (!/^\/t\/[^/]+\/?$/.test(url.pathname)) return null;
    } catch {
      return null;
    }
  }
  return ticketTokenFromQrText(text);
}

async function admit(
  db: Db,
  staff: StaffPrincipal,
  eventDayId: string,
  find: (c: DbClient) => Promise<RegRow | null>,
  method: 'qr' | 'manual',
  timeZone: string,
): Promise<CheckinResult> {
  return withTransaction(db, async (c) => {
    // Lock the scanned day: check-ins of one day are decided one after another (door safeguard).
    const day = await requireStaffDay(c, staff, eventDayId, true);
    const reg = await find(c);
    if (!reg) return red('invalid', 'Not a valid ticket for this event.');
    if (reg.event_id !== staff.eventId) return red('invalid', 'This ticket is for another event. Sign in to that event to scan it.');

    const guest = { name: [reg.first_name, reg.last_name].filter(Boolean).join(' '), company: reg.company };
    if (reg.status === 'cancelled') return red('cancelled', 'This registration was cancelled.', { guest, party_size: reg.party_size });
    if (reg.event_day_id !== day.id) {
      return red('wrong_day', `Ticket is valid on ${reg.day}.`, { valid_day: reg.day, guest, party_size: reg.party_size });
    }

    const { rows: [existing] } = await c.query<{ scanned_at: Date }>(
      'SELECT scanned_at FROM checkins WHERE registration_id = $1 AND undone_at IS NULL', [reg.id]);
    if (existing) {
      const at = new Intl.DateTimeFormat('en-GB', { timeZone, hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(existing.scanned_at);
      return red('already_checked_in', `Already admitted at ${at}`, {
        first_checkin_at: existing.scanned_at.toISOString(), guest, party_size: reg.party_size,
      });
    }

    const checkedIn = await checkedInHeadcount(c, day.id);
    if (checkedIn + reg.party_size > day.capacity) {
      return red('day_full', 'Capacity for this day is reached.', {
        guest, party_size: reg.party_size, day_counts: { capacity: day.capacity, checked_in: checkedIn },
      });
    }

    const id = uuidv7();
    try {
      await c.query('SAVEPOINT checkin');
      await c.query(
        `INSERT INTO checkins (id, registration_id, event_day_id, party_size, method, staff_access_id)
         VALUES ($1,$2,$3,$4,$5,$6)`,
        [id, reg.id, day.id, reg.party_size, method, staff.staffAccessId],
      );
    } catch (err) {
      if ((err as { code?: string }).code !== '23505') throw err;
      // Another device admitted the same ticket a moment ago (T-29).
      await c.query('ROLLBACK TO SAVEPOINT checkin');
      const { rows: [first] } = await c.query<{ scanned_at: Date }>(
        'SELECT scanned_at FROM checkins WHERE registration_id = $1 AND undone_at IS NULL', [reg.id]);
      return red('already_checked_in', 'Already admitted.', {
        first_checkin_at: first?.scanned_at.toISOString(), guest, party_size: reg.party_size,
      });
    }
    await writeOutbox(c, staff.eventId, 'checkin.created', id, {
      external_id: reg.external_id, day: reg.day, party_size: reg.party_size, method,
    });
    await writeAudit(c, {
      actorType: 'staff', actorId: staff.staffAccessId, action: 'checkin.create', objectType: 'checkin', objectId: id,
      detail: { method, day: reg.day, party_size: reg.party_size },
    });
    return {
      result: 'ok',
      color: 'green',
      message: 'Admitted',
      checkin_id: id,
      guest,
      party_size: reg.party_size,
      day_counts: { capacity: day.capacity, checked_in: checkedIn + reg.party_size },
    };
  });
}

export function checkInByQr(db: Db, staff: StaffPrincipal, eventDayId: string, qrText: string, appOrigin: string, timeZone: string) {
  const token = tokenFromQr(qrText, appOrigin);
  return admit(db, staff, eventDayId, async (c) => {
    if (!token) return null;
    const { rows } = await c.query<RegRow>(`${REG_SELECT} AND r.ticket_token = $1`, [token]);
    return rows[0] ?? null;
  }, 'qr', timeZone);
}

export async function checkInManual(db: Db, staff: StaffPrincipal, registrationId: string, eventDayId: string | undefined, timeZone: string) {
  let dayId = eventDayId;
  if (!dayId) {
    const { rows } = await db.query<{ event_day_id: string }>(
      `SELECT r.event_day_id FROM registrations r JOIN guests g ON g.id = r.guest_id WHERE r.id = $1 AND g.event_id = $2`,
      [registrationId, staff.eventId]);
    if (!rows[0]) throw new ApiError(404, 'not_found', 'Unknown registration.');
    dayId = rows[0].event_day_id;
  }
  return admit(db, staff, dayId, async (c) => {
    const { rows } = await c.query<RegRow>(`${REG_SELECT} AND r.id = $1`, [registrationId]);
    return rows[0] ?? null;
  }, 'manual', timeZone);
}

export async function undoCheckin(db: Db, staff: StaffPrincipal, checkinId: string, reason: string | undefined) {
  return withTransaction(db, async (c) => {
    const { rows: [row] } = await c.query<{ id: string; undone_at: Date | null; party_size: number; day: string; external_id: string | null }>(
      `SELECT c.id, c.undone_at, c.party_size, to_char(d.day, 'YYYY-MM-DD') AS day, g.external_id
       FROM checkins c JOIN event_days d ON d.id = c.event_day_id
       JOIN registrations r ON r.id = c.registration_id JOIN guests g ON g.id = r.guest_id
       WHERE c.id = $1 AND d.event_id = $2 FOR UPDATE OF c`,
      [checkinId, staff.eventId],
    );
    if (!row) throw new ApiError(404, 'not_found', 'Check-in not found.');
    if (row.undone_at) throw new ApiError(409, 'conflict', 'This check-in was already undone.');
    const { rows: [u] } = await c.query<{ undone_at: Date }>(
      'UPDATE checkins SET undone_at = now(), undone_reason = $2 WHERE id = $1 RETURNING undone_at',
      [checkinId, reason?.slice(0, 200) ?? null],
    );
    await writeOutbox(c, staff.eventId, 'checkin.undone', checkinId, { external_id: row.external_id, day: row.day, party_size: row.party_size });
    await writeAudit(c, {
      actorType: 'staff', actorId: staff.staffAccessId, action: 'checkin.undo', objectType: 'checkin', objectId: checkinId,
      detail: { reason: reason?.slice(0, 200) ?? null },
    });
    return { checkin_id: checkinId, undone_at: u!.undone_at.toISOString() };
  });
}

// ---------------------------------------------------------------- search, overview, day list

export const GUEST_PAGE_DEFAULT = 25;
export const GUEST_PAGE_MAX = 50;

interface GuestCursor { l: string; f: string; id: string }

function encodeCursor(c: GuestCursor): string {
  return Buffer.from(JSON.stringify(c), 'utf8').toString('base64url');
}

function decodeCursor(raw: string): GuestCursor {
  try {
    const c = JSON.parse(Buffer.from(raw, 'base64url').toString('utf8')) as GuestCursor;
    if (typeof c.l === 'string' && typeof c.f === 'string' && typeof c.id === 'string'
      && /^[0-9a-f-]{36}$/i.test(c.id)) return c;
  } catch {
    /* fall through */
  }
  throw new ApiError(400, 'validation_failed', 'Invalid cursor.');
}

/**
 * Guest list of one day for the door, page by page (keyset pagination: no OFFSET, so every page
 * costs the same). Without `q` all guests of the day are listed A-Z; with `q` (2+ characters)
 * only names/companies that match.
 */
export async function searchGuests(
  db: Queryable,
  staff: StaffPrincipal,
  eventDayId: string,
  q: string | undefined,
  opts: { limit?: number; cursor?: string } = {},
) {
  await requireStaffDay(db, staff, eventDayId);
  const term = (q ?? '').trim();
  if (term.length === 1) throw new ApiError(400, 'validation_failed', 'Search needs at least 2 characters.');
  const limit = Math.min(GUEST_PAGE_MAX, Math.max(1, opts.limit ?? GUEST_PAGE_DEFAULT));
  const cursor = opts.cursor ? decodeCursor(opts.cursor) : null;

  const params: unknown[] = [eventDayId];
  let filter = '';
  if (term) {
    params.push(`%${term.replace(/[\\%_]/g, (m) => `\\${m}`)}%`);
    const p = `$${params.length}`;
    filter += ` AND (concat_ws(' ', g.first_name, g.last_name) ILIKE ${p} OR concat_ws(' ', g.last_name, g.first_name) ILIKE ${p} OR g.company ILIKE ${p})`;
  }
  if (cursor) {
    params.push(cursor.l, cursor.f, cursor.id);
    const n = params.length;
    filter += ` AND (coalesce(g.last_name, ''), coalesce(g.first_name, ''), r.id) > ($${n - 2}::text, $${n - 1}::text, $${n}::uuid)`;
  }
  params.push(limit + 1);

  const { rows } = await db.query<{
    registration_id: string; first_name: string | null; last_name: string | null; company: string | null;
    party_size: number; status: string; checkin_id: string | null; checked_in_at: Date | null;
  }>(
    `SELECT r.id AS registration_id, g.first_name, g.last_name, g.company, r.party_size, r.status,
            c.id AS checkin_id, c.scanned_at AS checked_in_at
     FROM registrations r JOIN guests g ON g.id = r.guest_id
     LEFT JOIN checkins c ON c.registration_id = r.id AND c.undone_at IS NULL
     WHERE r.event_day_id = $1 AND g.deleted_at IS NULL
       -- a cancelled registration is only listed when the guest has no newer active one
       AND (r.status = 'confirmed' OR NOT EXISTS (
             SELECT 1 FROM registrations r2 WHERE r2.guest_id = r.guest_id AND r2.status = 'confirmed'))
       ${filter}
     ORDER BY coalesce(g.last_name, ''), coalesce(g.first_name, ''), r.id
     LIMIT $${params.length}`,
    params,
  );
  const page = rows.slice(0, limit);
  const last = page[page.length - 1];
  return {
    next_cursor: rows.length > limit && last
      ? encodeCursor({ l: last.last_name ?? '', f: last.first_name ?? '', id: last.registration_id })
      : null,
    items: page.map((r) => ({
      registration_id: r.registration_id,
      name: [r.first_name, r.last_name].filter(Boolean).join(' '),
      company: r.company,
      party_size: r.party_size,
      status: r.status === 'cancelled' ? 'cancelled' : r.checkin_id ? 'checked_in' : 'registered',
      checkin_id: r.checkin_id,
      checked_in_at: r.checked_in_at ? r.checked_in_at.toISOString() : null,
    })),
  };
}

/**
 * Events a door team can sign in to (event picker before the PIN): only events with an active
 * team PIN whose last day is not over yet (in the event timezone). Names and dates only.
 */
export async function listStaffEvents(db: Queryable) {
  const { rows } = await db.query<{
    slug: string; name: string; location_text: string | null; first_day: string; last_day: string;
  }>(
    `SELECT e.slug, e.name, e.location_text,
            to_char(min(d.day), 'YYYY-MM-DD') AS first_day, to_char(max(d.day), 'YYYY-MM-DD') AS last_day
     FROM events e
     JOIN event_days d ON d.event_id = e.id
     WHERE EXISTS (SELECT 1 FROM staff_access a WHERE a.event_id = e.id AND a.active)
     GROUP BY e.id
     HAVING max(d.day) >= (now() AT TIME ZONE e.timezone)::date
     ORDER BY min(d.day), e.name
     LIMIT 50`,
  );
  return { items: rows };
}

export async function overview(db: Queryable, staff: StaffPrincipal, eventDayId: string) {
  const day = await requireStaffDay(db, staff, eventDayId);
  const { rows: [r] } = await db.query<{ registered: number; checked_in: number; last_checkin_at: Date | null }>(
    `SELECT
       COALESCE((SELECT sum(party_size) FROM registrations WHERE event_day_id = $1 AND status = 'confirmed'), 0)::int AS registered,
       COALESCE((SELECT sum(party_size) FROM checkins WHERE event_day_id = $1 AND undone_at IS NULL), 0)::int AS checked_in,
       (SELECT max(scanned_at) FROM checkins WHERE event_day_id = $1 AND undone_at IS NULL) AS last_checkin_at`,
    [day.id],
  );
  return {
    event_day_id: day.id,
    day: day.day,
    capacity: day.capacity,
    registered_headcount: r!.registered,
    checked_in_headcount: r!.checked_in,
    free_places: Math.max(0, day.capacity - r!.registered),
    last_checkin_at: r!.last_checkin_at ? r!.last_checkin_at.toISOString() : null,
  };
}

export async function dayListRows(db: Queryable, staff: StaffPrincipal, eventDayId: string) {
  const day = await requireStaffDay(db, staff, eventDayId);
  const { rows } = await db.query<{
    last_name: string | null; first_name: string | null; company: string | null; party_size: number; checked_in_at: Date | null;
  }>(
    `SELECT g.last_name, g.first_name, g.company, r.party_size, c.scanned_at AS checked_in_at
     FROM registrations r JOIN guests g ON g.id = r.guest_id
     LEFT JOIN checkins c ON c.registration_id = r.id AND c.undone_at IS NULL
     WHERE r.event_day_id = $1 AND r.status = 'confirmed' AND g.deleted_at IS NULL
     ORDER BY g.last_name NULLS LAST, g.first_name NULLS LAST`,
    [day.id],
  );
  return { day, rows };
}
