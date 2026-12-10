/**
 * CSV exports (briefing 4.6). UTF-8 with BOM, `;`, header row, times in the event timezone
 * (Europe/Berlin) as ISO 8601 with offset. registrations.csv never contains tokens.
 */
import { formatInviteCode } from '@event-pass/schema/constants';
import type { Queryable } from '../db.js';
import { toCsv, type CsvSeparator } from '../lib/csv.js';
import { isoInZone } from '../lib/time.js';

export const REGISTRATION_COLUMNS = [
  'external_id', 'email', 'first_name', 'last_name', 'company', 'job_title', 'segment', 'day', 'party_size',
  'registration_status', 'registered_at', 'checked_in', 'checked_in_at', 'checked_in_party_size',
] as const;

/**
 * One row per guest. The registration shown is the active one, else the latest cancelled one;
 * guests who never registered appear with status `not_registered` (they are lead data too).
 */
export async function registrationsCsv(db: Queryable, eventId: string, timezone: string, sep: CsvSeparator = ';'): Promise<string> {
  const { rows } = await db.query<{
    external_id: string | null; email: string; first_name: string | null; last_name: string | null;
    company: string | null; job_title: string | null; segment: string | null;
    day: string | null; party_size: number | null; status: string | null; registered_at: Date | null;
    checked_in_at: Date | null; checked_in_party_size: number | null;
  }>(
    `SELECT g.external_id, g.email::text AS email, g.first_name, g.last_name, g.company, g.job_title, g.segment,
            to_char(d.day, 'YYYY-MM-DD') AS day, r.party_size, r.status, r.created_at AS registered_at,
            c.scanned_at AS checked_in_at, c.party_size AS checked_in_party_size
     FROM guests g
     LEFT JOIN LATERAL (
       SELECT * FROM registrations r WHERE r.guest_id = g.id
       ORDER BY (r.status = 'confirmed') DESC, r.created_at DESC LIMIT 1
     ) r ON true
     LEFT JOIN event_days d ON d.id = r.event_day_id
     LEFT JOIN checkins c ON c.registration_id = r.id AND c.undone_at IS NULL
     WHERE g.event_id = $1 AND g.deleted_at IS NULL
     ORDER BY g.last_name NULLS LAST, g.first_name NULLS LAST, g.email`,
    [eventId],
  );
  return toCsv(
    [...REGISTRATION_COLUMNS],
    rows.map((r) => [
      r.external_id, r.email, r.first_name, r.last_name, r.company, r.job_title, r.segment,
      r.day, r.party_size, r.status ?? 'not_registered',
      r.registered_at ? isoInZone(r.registered_at, timezone) : '',
      r.checked_in_at ? 'yes' : 'no',
      r.checked_in_at ? isoInZone(r.checked_in_at, timezone) : '',
      r.checked_in_party_size,
    ]),
    sep,
  );
}

/** For the customer's mail merge: one personal link and code per guest. Contains credentials: admin only. */
export async function linksCsv(db: Queryable, eventId: string, appOrigin: string, sep: CsvSeparator = ';'): Promise<string> {
  const { rows } = await db.query<{ external_id: string | null; email: string; invite_token: string; invite_code: string }>(
    `SELECT external_id, email::text AS email, invite_token, invite_code FROM guests
     WHERE event_id = $1 AND deleted_at IS NULL ORDER BY created_at, id`,
    [eventId],
  );
  return toCsv(
    ['external_id', 'email', 'invite_link', 'invite_code'],
    rows.map((r) => [r.external_id, r.email, `${appOrigin}/i/${r.invite_token}`, formatInviteCode(r.invite_code)]),
    sep,
  );
}
