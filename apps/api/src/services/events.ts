/**
 * Event configuration, shared by the admin API and the CLI. Every change is audited.
 */
import { hash as argon2Hash } from '@node-rs/argon2';
import { EventCreate, EventDayUpsert, Theme } from '@event-pass/schema';
import { z } from 'zod';
import { withTransaction, type Db, type Queryable } from '../db.js';
import { writeAudit } from '../lib/audit.js';
import { ApiError } from '../lib/errors.js';
import { uuidv7 } from '../lib/ids.js';

export interface Actor {
  actorType: 'system' | 'api_key' | 'admin' | 'guest' | 'staff';
  actorId: string | null;
}

/** argon2id parameters for staff PINs (OWASP baseline: m=19 MiB, t=2, p=1). */
export const ARGON2_OPTIONS = { algorithm: 2 /* Argon2id */, memoryCost: 19456, timeCost: 2, parallelism: 1 } as const;

export const EVENT_COLUMNS = `id, slug, name, location_text, timezone, theme, privacy_url, privacy_version,
  companions_max, max_days_per_guest, registration_open, qr_released_at, retention_delete_after, created_at, updated_at`;

export interface EventRow {
  id: string;
  slug: string;
  name: string;
  location_text: string | null;
  timezone: string;
  theme: Theme;
  privacy_url: string | null;
  privacy_version: string | null;
  companions_max: number;
  max_days_per_guest: number;
  registration_open: boolean;
  qr_released_at: Date | null;
  retention_delete_after: string | null;
  created_at: Date;
  updated_at: Date;
}

/** PATCH body: every field optional and WITHOUT defaults, so omitted fields are never reset. */
export const EventPatch = z
  .object({
    name: z.string().min(1),
    location_text: z.string().nullable(),
    theme: Theme,
    privacy_url: z.string().url().nullable(),
    privacy_version: z.string().nullable(),
    companions_max: z.number().int().min(0).max(3),
    max_days_per_guest: z.number().int().min(1),
    registration_open: z.boolean(),
    qr_released_at: z.string().datetime({ offset: true }).nullable(),
    retention_delete_after: z.string().regex(/^\d{4}-\d{2}-\d{2}$/).nullable(),
  })
  .partial()
  .strict()
  .refine((v) => Object.values(v).some((x) => x !== undefined), 'nothing to change');
export type EventPatch = z.infer<typeof EventPatch>;

export async function getEventById(db: Queryable, id: string): Promise<EventRow | null> {
  const { rows } = await db.query<EventRow>(`SELECT ${EVENT_COLUMNS} FROM events WHERE id = $1`, [id]);
  return rows[0] ?? null;
}

export async function getEventBySlug(db: Queryable, slug: string): Promise<EventRow | null> {
  const { rows } = await db.query<EventRow>(`SELECT ${EVENT_COLUMNS} FROM events WHERE slug = $1`, [slug]);
  return rows[0] ?? null;
}

export async function requireEventBySlug(db: Queryable, slug: string): Promise<EventRow> {
  const ev = await getEventBySlug(db, slug);
  if (!ev) throw new ApiError(404, 'not_found', `Event "${slug}" not found.`);
  return ev;
}

export async function createEvent(db: Db, input: unknown, actor: Actor): Promise<EventRow> {
  const e = EventCreate.parse(input);
  const id = uuidv7();
  return withTransaction(db, async (c) => {
    const exists = await c.query('SELECT 1 FROM events WHERE slug = $1', [e.slug]);
    if (exists.rowCount) throw new ApiError(409, 'conflict', `Event slug "${e.slug}" already exists.`);
    const { rows } = await c.query<EventRow>(
      `INSERT INTO events (id, slug, name, location_text, timezone, theme, privacy_url, privacy_version, companions_max,
                           max_days_per_guest, registration_open, qr_released_at, retention_delete_after)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13) RETURNING ${EVENT_COLUMNS}`,
      [id, e.slug, e.name, e.location_text ?? null, e.timezone, e.theme, e.privacy_url ?? null, e.privacy_version ?? null,
        e.companions_max, e.max_days_per_guest, e.registration_open, e.qr_released_at ?? null, e.retention_delete_after ?? null],
    );
    await writeAudit(c, { ...actor, action: 'event.create', objectType: 'event', objectId: id, detail: { slug: e.slug } });
    return rows[0]!;
  });
}

const PATCHABLE = [
  'name', 'location_text', 'theme', 'privacy_url', 'privacy_version', 'companions_max',
  'max_days_per_guest', 'registration_open', 'qr_released_at', 'retention_delete_after',
] as const;

export async function updateEvent(db: Db, id: string, input: unknown, actor: Actor): Promise<EventRow> {
  const patch = EventPatch.parse(input);
  if (patch.max_days_per_guest !== undefined && patch.max_days_per_guest > 1) {
    // The guest API has a single registration per guest (see docs/decisions.md Q2).
    throw new ApiError(400, 'validation_failed', 'max_days_per_guest > 1 is not supported in v1.');
  }
  const sets: string[] = [];
  const values: unknown[] = [];
  const fields: string[] = [];
  for (const col of PATCHABLE) {
    const v = (patch as Record<string, unknown>)[col];
    if (v === undefined) continue;
    values.push(v);
    sets.push(`${col} = $${values.length}`);
    fields.push(col);
  }
  values.push(id);
  return withTransaction(db, async (c) => {
    const { rows } = await c.query<EventRow>(
      `UPDATE events SET ${sets.join(', ')} WHERE id = $${values.length} RETURNING ${EVENT_COLUMNS}`,
      values,
    );
    if (!rows[0]) throw new ApiError(404, 'not_found', 'Event not found.');
    const detail: Record<string, unknown> = { fields };
    if (patch.qr_released_at !== undefined) detail.qr_released_at = patch.qr_released_at;
    if (patch.registration_open !== undefined) detail.registration_open = patch.registration_open;
    await writeAudit(c, { ...actor, action: 'event.update', objectType: 'event', objectId: id, detail });
    return rows[0];
  });
}

export interface DayRow {
  id: string;
  event_id: string;
  day: string;
  label: string | null;
  capacity: number;
  registration_closed: boolean;
  doors_open: string | null;
  doors_close: string | null;
}

export async function upsertDay(db: Db, eventId: string, day: string, input: unknown, actor: Actor): Promise<DayRow> {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || Number.isNaN(Date.parse(`${day}T00:00:00Z`))) {
    throw new ApiError(400, 'validation_failed', 'day must be YYYY-MM-DD.');
  }
  const d = EventDayUpsert.parse(input ?? {});
  return withTransaction(db, async (c) => {
    const ev = await c.query('SELECT 1 FROM events WHERE id = $1', [eventId]);
    if (!ev.rowCount) throw new ApiError(404, 'not_found', 'Event not found.');
    const { rows } = await c.query<DayRow>(
      `INSERT INTO event_days (id, event_id, day, label, capacity, registration_closed, doors_open, doors_close)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8)
       ON CONFLICT (event_id, day) DO UPDATE SET
         label = COALESCE(EXCLUDED.label, event_days.label),
         capacity = EXCLUDED.capacity,
         registration_closed = EXCLUDED.registration_closed,
         doors_open = COALESCE(EXCLUDED.doors_open, event_days.doors_open),
         doors_close = COALESCE(EXCLUDED.doors_close, event_days.doors_close)
       RETURNING id, event_id, day, label, capacity, registration_closed,
                 to_char(doors_open, 'HH24:MI') AS doors_open, to_char(doors_close, 'HH24:MI') AS doors_close`,
      [uuidv7(), eventId, day, d.label ?? null, d.capacity, d.registration_closed, d.doors_open ?? null, d.doors_close ?? null],
    );
    await writeAudit(c, { ...actor, action: 'event_day.upsert', objectType: 'event_day', objectId: rows[0]!.id,
      detail: { day, capacity: d.capacity, registration_closed: d.registration_closed } });
    return rows[0]!;
  });
}

/** Create or rotate a door PIN. Rotating ends all sessions of that access. */
export async function setStaffPin(
  db: Db,
  eventId: string,
  label: string,
  pin: string,
  actor: Actor,
): Promise<{ id: string; label: string; rotated: boolean }> {
  if (!/^\d{6,8}$/.test(pin)) throw new ApiError(400, 'validation_failed', 'PIN must be 6 to 8 digits.');
  const pinHash = await argon2Hash(pin, ARGON2_OPTIONS);
  return withTransaction(db, async (c) => {
    const ev = await c.query('SELECT 1 FROM events WHERE id = $1', [eventId]);
    if (!ev.rowCount) throw new ApiError(404, 'not_found', 'Event not found.');
    const { rows } = await c.query<{ id: string }>(
      'SELECT id FROM staff_access WHERE event_id = $1 AND label = $2 FOR UPDATE', [eventId, label]);
    if (rows[0]) {
      const id = rows[0].id;
      await c.query('UPDATE staff_access SET pin_hash = $1, failed_attempts = 0, locked_until = NULL, active = true WHERE id = $2', [pinHash, id]);
      const del = await c.query('DELETE FROM staff_sessions WHERE staff_access_id = $1', [id]);
      await writeAudit(c, { ...actor, action: 'staff_access.rotate', objectType: 'staff_access', objectId: id, detail: { label, sessions_ended: del.rowCount } });
      return { id, label, rotated: true };
    }
    const id = uuidv7();
    await c.query('INSERT INTO staff_access (id, event_id, label, pin_hash) VALUES ($1,$2,$3,$4)', [id, eventId, label, pinHash]);
    await writeAudit(c, { ...actor, action: 'staff_access.create', objectType: 'staff_access', objectId: id, detail: { label } });
    return { id, label, rotated: false };
  });
}
