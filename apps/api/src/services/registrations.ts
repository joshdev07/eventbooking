/**
 * Guest-facing reads and the race-safe registration (briefing 3.1, 4.2).
 *
 * Capacity: registration creation locks the event_days row (SELECT ... FOR UPDATE), sums the
 * party_size of confirmed registrations and inserts only if the day still has room. The guest
 * row is locked first, so two requests of the same guest are serialised too.
 */
import { RegistrationPut } from '@event-pass/schema';
import type { Db, DbClient, Queryable } from '../db.js';
import { writeAudit } from '../lib/audit.js';
import { ApiError } from '../lib/errors.js';
import { uuidv7 } from '../lib/ids.js';
import { writeOutbox } from '../lib/outbox.js';
import { newToken } from '../lib/tokens.js';
import type { EventRow } from './events.js';

export interface GuestRow {
  id: string;
  event_id: string;
  external_id: string | null;
  email: string;
  first_name: string | null;
  last_name: string | null;
  company: string | null;
  job_title: string | null;
  locale: 'de' | 'en';
  preferred_day: string | null;
  /** From the import; NULL = the event's companions_max. */
  companions_max: number | null;
}

/** Companions this guest may bring: their own value from the import, never above the event's limit. */
export function companionsAllowed(guest: Pick<GuestRow, 'companions_max'>, eventMax: number): number {
  return Math.min(guest.companions_max ?? eventMax, eventMax);
}

export interface ActiveRegistration {
  id: string;
  event_day_id: string;
  day: string;
  party_size: number;
  status: 'confirmed';
  ticket_token: string;
  created_at: Date;
  /** Time of the active (not undone) check-in, null before the door scan. */
  checked_in_at: Date | null;
}

const invalidInvite = () => new ApiError(404, 'invalid_invite', 'This invitation link is not valid.');

/** Same query, same error for malformed and unknown tokens (T-04). */
export async function findGuestByToken(db: Queryable, token: string, lock = false): Promise<GuestRow> {
  const normalized = token.length <= 64 ? token.toUpperCase() : '';
  const { rows } = await db.query<GuestRow>(
    `SELECT g.id, g.event_id, g.external_id, g.email::text AS email, g.first_name, g.last_name, g.company, g.job_title, g.locale,
            to_char(g.preferred_day, 'YYYY-MM-DD') AS preferred_day, g.companions_max
     FROM guests g WHERE g.invite_token = $1 AND g.deleted_at IS NULL ${lock ? 'FOR UPDATE' : ''}`,
    [normalized],
  );
  if (!rows[0]) throw invalidInvite();
  return rows[0];
}

export async function activeRegistration(db: Queryable, guestId: string): Promise<ActiveRegistration | null> {
  const { rows } = await db.query<ActiveRegistration>(
    `SELECT r.id, r.event_day_id, to_char(d.day, 'YYYY-MM-DD') AS day, r.party_size, r.status, r.ticket_token, r.created_at,
            (SELECT c.scanned_at FROM checkins c WHERE c.registration_id = r.id AND c.undone_at IS NULL) AS checked_in_at
     FROM registrations r JOIN event_days d ON d.id = r.event_day_id
     WHERE r.guest_id = $1 AND r.status = 'confirmed'
     ORDER BY r.created_at DESC LIMIT 1`,
    [guestId],
  );
  return rows[0] ?? null;
}

export interface DayAvailability {
  event_day_id: string;
  day: string;
  label: string | null;
  capacity: number;
  free: number;
  open: boolean;
}

export async function dayAvailability(db: Queryable, event: Pick<EventRow, 'id' | 'registration_open'>): Promise<DayAvailability[]> {
  const { rows } = await db.query<{ id: string; day: string; label: string | null; capacity: number; registration_closed: boolean; booked: number }>(
    `SELECT d.id, to_char(d.day, 'YYYY-MM-DD') AS day, d.label, d.capacity, d.registration_closed,
            COALESCE((SELECT sum(r.party_size) FROM registrations r WHERE r.event_day_id = d.id AND r.status = 'confirmed'), 0)::int AS booked
     FROM event_days d WHERE d.event_id = $1 ORDER BY d.day`,
    [event.id],
  );
  return rows.map((d) => {
    const free = Math.max(0, d.capacity - d.booked);
    return {
      event_day_id: d.id,
      day: d.day,
      label: d.label,
      capacity: d.capacity,
      free,
      open: event.registration_open && !d.registration_closed && free > 0,
    };
  });
}

export function registrationView(r: ActiveRegistration) {
  return {
    id: r.id,
    event_day_id: r.event_day_id,
    day: r.day,
    party_size: r.party_size,
    status: r.status,
    created_at: r.created_at.toISOString(),
    checked_in_at: r.checked_in_at ? r.checked_in_at.toISOString() : null,
  };
}

export interface PutResult {
  created: boolean;
  registration: ActiveRegistration;
}

async function hasActiveCheckin(c: DbClient, registrationId: string): Promise<boolean> {
  const { rowCount } = await c.query('SELECT 1 FROM checkins WHERE registration_id = $1 AND undone_at IS NULL', [registrationId]);
  return !!rowCount;
}

export async function putRegistration(db: Db, token: string, body: unknown): Promise<PutResult> {
  const input = RegistrationPut.parse(body);
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const guest = await findGuestByToken(client, token, true);
    const { rows: [event] } = await client.query<EventRow>(
      'SELECT id, registration_open, companions_max, privacy_version, timezone FROM events WHERE id = $1',
      [guest.event_id],
    );
    if (!event) throw invalidInvite();
    if (!event.registration_open) throw new ApiError(409, 'registration_closed', 'Registration is closed.');
    if (!input.consent.accepted) throw new ApiError(422, 'consent_required', 'Consent to the privacy notice is required.');
    if (event.privacy_version && input.consent.privacy_version !== event.privacy_version) {
      // The guest saw an outdated privacy text; the client must reload and ask again.
      throw new ApiError(422, 'consent_required', 'The privacy notice has changed. Please review it again.');
    }
    const companions = companionsAllowed(guest, event.companions_max);
    if (input.party_size > companions + 1) {
      throw new ApiError(422, 'party_size_invalid', `At most ${companions} companions are allowed.`);
    }

    const existing = await activeRegistration(client, guest.id);
    if (existing && (await hasActiveCheckin(client, existing.id))) {
      throw new ApiError(409, 'conflict', 'This registration has already been checked in.');
    }

    // Lock the target day; all capacity decisions for this day are serialised here.
    const { rows: [day] } = await client.query<{ id: string; day: string; capacity: number; registration_closed: boolean }>(
      `SELECT id, to_char(day, 'YYYY-MM-DD') AS day, capacity, registration_closed
       FROM event_days WHERE id = $1 AND event_id = $2 FOR UPDATE`,
      [input.event_day_id, event.id],
    );
    if (!day) throw new ApiError(400, 'validation_failed', 'Unknown event day.');
    if (day.registration_closed) throw new ApiError(409, 'registration_closed', 'Registration for this day is closed.');

    const { rows: [sum] } = await client.query<{ booked: number }>(
      `SELECT COALESCE(sum(party_size), 0)::int AS booked FROM registrations
       WHERE event_day_id = $1 AND status = 'confirmed' AND guest_id <> $2`,
      [day.id, guest.id],
    );
    if ((sum?.booked ?? 0) + input.party_size > day.capacity) {
      throw new ApiError(409, 'day_full', 'This day is fully booked.');
    }

    // Profile: only the fields sent; email is the key and never changes here.
    const p = input.profile;
    const nextProfile = {
      first_name: p.first_name !== undefined ? p.first_name : guest.first_name,
      last_name: p.last_name !== undefined ? p.last_name : guest.last_name,
      company: p.company !== undefined ? p.company : guest.company,
      job_title: p.job_title !== undefined ? p.job_title : guest.job_title,
      locale: input.locale ?? guest.locale,
    };
    const profileChanged = (Object.keys(nextProfile) as (keyof typeof nextProfile)[]).some((k) => nextProfile[k] !== guest[k]);
    if (profileChanged) {
      await client.query(
        'UPDATE guests SET first_name = $2, last_name = $3, company = $4, job_title = $5, locale = $6 WHERE id = $1',
        [guest.id, nextProfile.first_name, nextProfile.last_name, nextProfile.company, nextProfile.job_title, nextProfile.locale],
      );
      await writeOutbox(client, event.id, 'guest.updated', guest.id, {
        external_id: guest.external_id, email: guest.email, ...nextProfile,
      });
    }

    const privacyVersion = event.privacy_version ?? input.consent.privacy_version;
    const outboxPayload = (r: { day: string; party_size: number }) => ({
      external_id: guest.external_id, email: guest.email, day: r.day, party_size: r.party_size,
    });
    let result: PutResult;

    if (existing && existing.event_day_id === day.id) {
      // Same day: change party size / renew consent; ticket stays the same.
      const { rows: [updated] } = await client.query<ActiveRegistration>(
        `UPDATE registrations SET party_size = $2, consent_at = now(), privacy_version = $3 WHERE id = $1
         RETURNING id, event_day_id, $4::text AS day, party_size, status, ticket_token, created_at, NULL::timestamptz AS checked_in_at`,
        [existing.id, input.party_size, privacyVersion, day.day],
      );
      if (existing.party_size !== input.party_size) {
        await writeOutbox(client, event.id, 'registration.confirmed', existing.id, outboxPayload(updated!));
      }
      result = { created: false, registration: updated! };
    } else {
      if (existing) {
        // Day change: cancel the old registration (frees its places), then create the new one.
        await client.query(
          `UPDATE registrations SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [existing.id]);
        await writeOutbox(client, event.id, 'registration.cancelled', existing.id, outboxPayload(existing));
      }
      const id = uuidv7();
      const { rows: [created] } = await client.query<ActiveRegistration>(
        `INSERT INTO registrations (id, guest_id, event_day_id, party_size, status, ticket_token, consent_at, privacy_version)
         VALUES ($1,$2,$3,$4,'confirmed',$5,now(),$6)
         RETURNING id, event_day_id, $7::text AS day, party_size, status, ticket_token, created_at, NULL::timestamptz AS checked_in_at`,
        [id, guest.id, day.id, input.party_size, newToken(), privacyVersion, day.day],
      );
      await writeOutbox(client, event.id, 'registration.confirmed', id, outboxPayload(created!));
      result = { created: !existing, registration: created! };
    }

    await writeAudit(client, {
      actorType: 'guest', actorId: guest.id,
      action: result.created ? 'registration.create' : 'registration.update',
      objectType: 'registration', objectId: result.registration.id,
      detail: { day: day.day, party_size: input.party_size, privacy_version: privacyVersion },
    });
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    // Serialisation on the partial unique index (two parallel first registrations of one guest).
    if ((err as { code?: string }).code === '23505') throw new ApiError(409, 'conflict', 'Please try again.');
    throw err;
  } finally {
    client.release();
  }
}

export async function cancelRegistration(db: Db, token: string): Promise<void> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    const guest = await findGuestByToken(client, token, true);
    const existing = await activeRegistration(client, guest.id);
    if (!existing) throw new ApiError(404, 'no_registration', 'There is no active registration.');
    if (await hasActiveCheckin(client, existing.id)) {
      throw new ApiError(409, 'conflict', 'This registration has already been checked in.');
    }
    await client.query(`UPDATE registrations SET status = 'cancelled', cancelled_at = now() WHERE id = $1`, [existing.id]);
    await writeOutbox(client, guest.event_id, 'registration.cancelled', existing.id, {
      external_id: guest.external_id, email: guest.email, day: existing.day, party_size: existing.party_size,
    });
    await writeAudit(client, {
      actorType: 'guest', actorId: guest.id, action: 'registration.cancel',
      objectType: 'registration', objectId: existing.id, detail: { day: existing.day, party_size: existing.party_size },
    });
    await client.query('COMMIT');
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}
