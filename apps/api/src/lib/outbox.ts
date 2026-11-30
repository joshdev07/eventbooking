import type { OutboxType } from '@event-pass/schema/constants';
import type { Queryable } from '../db.js';

/** Append one row to the changes feed (4.6). Call inside the same transaction as the change. */
export async function writeOutbox(
  db: Queryable,
  eventId: string,
  type: OutboxType,
  objectId: string,
  payload: Record<string, unknown>,
): Promise<void> {
  await db.query('INSERT INTO outbox (event_id, type, object_id, payload) VALUES ($1, $2, $3, $4)', [
    eventId,
    type,
    objectId,
    payload,
  ]);
}
