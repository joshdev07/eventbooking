/**
 * Deletion of personal data (briefing 8.5 and 8.6).
 * Event purge: deletes check-ins, registrations, guests, staff sessions and import reports,
 * empties outbox payloads (sequence numbers stay so adapters do not break) and scrubs
 * audit_log.detail of the affected objects. Only counts remain.
 * Guest purge: the same for one guest, found by external_id or email.
 */
import { withTransaction, type Db, type DbClient } from '../db.js';
import { writeAudit } from '../lib/audit.js';
import { ApiError } from '../lib/errors.js';
import type { Actor } from './events.js';

export type PurgeCounts = Record<string, number>;

async function purgeGuests(c: DbClient, eventId: string, guestIds: string[]): Promise<PurgeCounts> {
  if (guestIds.length === 0) return { guests: 0, registrations: 0, checkins: 0, outbox_scrubbed: 0, audit_scrubbed: 0 };
  const regIds = (await c.query<{ id: string }>('SELECT id FROM registrations WHERE guest_id = ANY($1)', [guestIds])).rows.map((r) => r.id);
  const checkinIds = regIds.length
    ? (await c.query<{ id: string }>('SELECT id FROM checkins WHERE registration_id = ANY($1)', [regIds])).rows.map((r) => r.id)
    : [];
  const objectIds = [...guestIds, ...regIds, ...checkinIds];

  const checkins = checkinIds.length ? (await c.query('DELETE FROM checkins WHERE id = ANY($1)', [checkinIds])).rowCount ?? 0 : 0;
  const registrations = regIds.length ? (await c.query('DELETE FROM registrations WHERE id = ANY($1)', [regIds])).rowCount ?? 0 : 0;
  const guests = (await c.query('DELETE FROM guests WHERE id = ANY($1)', [guestIds])).rowCount ?? 0;
  const outbox = (await c.query(
    `UPDATE outbox SET payload = '{}'::jsonb WHERE event_id = $1 AND object_id = ANY($2) AND payload <> '{}'::jsonb`,
    [eventId, objectIds],
  )).rowCount ?? 0;
  const audit = (await c.query(
    `UPDATE audit_log SET detail = NULL
     WHERE (object_id = ANY($1::text[]) OR (actor_type = 'guest' AND actor_id = ANY($2::text[]))) AND detail IS NOT NULL`,
    [objectIds, guestIds],
  )).rowCount ?? 0;
  return { guests, registrations, checkins, outbox_scrubbed: outbox, audit_scrubbed: audit };
}

export async function purgeEvent(db: Db, eventId: string, actor: Actor): Promise<PurgeCounts> {
  return withTransaction(db, async (c) => {
    const ev = await c.query('SELECT 1 FROM events WHERE id = $1 FOR UPDATE', [eventId]);
    if (!ev.rowCount) throw new ApiError(404, 'not_found', 'Event not found.');
    const guestIds = (await c.query<{ id: string }>('SELECT id FROM guests WHERE event_id = $1', [eventId])).rows.map((r) => r.id);
    const counts = await purgeGuests(c, eventId, guestIds);
    counts.outbox_scrubbed! += (await c.query(
      `UPDATE outbox SET payload = '{}'::jsonb WHERE event_id = $1 AND payload <> '{}'::jsonb`, [eventId])).rowCount ?? 0;
    counts.import_reports = (await c.query(
      `UPDATE import_batches SET report = '[]'::jsonb, filename = NULL WHERE event_id = $1`, [eventId])).rowCount ?? 0;
    counts.staff_sessions = (await c.query(
      'DELETE FROM staff_sessions WHERE staff_access_id IN (SELECT id FROM staff_access WHERE event_id = $1)', [eventId])).rowCount ?? 0;
    await writeAudit(c, { ...actor, action: 'event.purge', objectType: 'event', objectId: eventId, detail: counts });
    return counts;
  });
}

export async function purgeGuest(
  db: Db,
  eventId: string,
  by: { external_id?: string; email?: string },
  actor: Actor,
): Promise<PurgeCounts> {
  if (!by.external_id && !by.email) throw new ApiError(400, 'validation_failed', 'external_id or email is required.');
  return withTransaction(db, async (c) => {
    const { rows } = await c.query<{ id: string }>(
      `SELECT id FROM guests WHERE event_id = $1 AND (($2::text IS NOT NULL AND external_id = $2) OR ($3::text IS NOT NULL AND email = $3::citext))`,
      [eventId, by.external_id ?? null, by.email ?? null],
    );
    if (rows.length === 0) throw new ApiError(404, 'not_found', 'Guest not found.');
    const counts = await purgeGuests(c, eventId, rows.map((r) => r.id));
    await writeAudit(c, { ...actor, action: 'guest.purge', objectType: 'event', objectId: eventId, detail: counts });
    return counts;
  });
}

/** The text the admin must type to delete an event (decision D17). */
export function deleteConfirmText(eventName: string): string {
  return `confirm delete ${eventName}`;
}

/** Spaces and letter case do not matter; the words and the event name do. */
export function deleteConfirmMatches(typed: string, eventName: string): boolean {
  const norm = (s: string) => s.trim().replace(/\s+/g, ' ').toLowerCase();
  return norm(typed) === norm(deleteConfirmText(eventName));
}

/**
 * Delete an event and everything that belongs to it (decision D17): guests, registrations,
 * check-ins, days, door team access and sessions, event-bound API keys, import history and its
 * change-feed entries. Personal data in the audit log is scrubbed as in a purge; the audit log
 * keeps one entry with the counts. Cannot be undone.
 */
export async function deleteEvent(db: Db, eventId: string, actor: Actor): Promise<PurgeCounts> {
  return withTransaction(db, async (c) => {
    const ev = await c.query<{ slug: string }>('SELECT slug FROM events WHERE id = $1 FOR UPDATE', [eventId]);
    if (!ev.rows[0]) throw new ApiError(404, 'not_found', 'Event not found.');
    const guestIds = (await c.query<{ id: string }>('SELECT id FROM guests WHERE event_id = $1', [eventId])).rows.map((r) => r.id);
    const counts = await purgeGuests(c, eventId, guestIds);
    const del = async (sql: string) => (await c.query(sql, [eventId])).rowCount ?? 0;
    counts.outbox_deleted = await del('DELETE FROM outbox WHERE event_id = $1');
    counts.import_batches = await del('DELETE FROM import_batches WHERE event_id = $1');
    counts.staff_sessions = await del('DELETE FROM staff_sessions WHERE staff_access_id IN (SELECT id FROM staff_access WHERE event_id = $1)');
    counts.staff_access = await del('DELETE FROM staff_access WHERE event_id = $1');
    counts.api_keys = await del('DELETE FROM api_keys WHERE event_id = $1');
    counts.days = await del('DELETE FROM event_days WHERE event_id = $1');
    await c.query('DELETE FROM events WHERE id = $1', [eventId]);
    await writeAudit(c, { ...actor, action: 'event.delete', objectType: 'event', objectId: eventId, detail: { slug: ev.rows[0].slug, ...counts } });
    return counts;
  });
}
