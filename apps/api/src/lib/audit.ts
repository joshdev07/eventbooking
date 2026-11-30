import type { AuditActorType } from '@event-pass/schema/constants';
import type { Queryable } from '../db.js';

export interface AuditEntry {
  actorType: AuditActorType;
  actorId?: string | null;
  action: string;
  objectType?: string | null;
  objectId?: string | null;
  /** Never raw PINs, tokens or full emails. */
  detail?: Record<string, unknown> | null;
}

const FORBIDDEN_DETAIL_KEYS = /pin|token|password|secret|email|key$/i;

/** Defensive scrub: drop keys that must never reach the audit log. */
export function scrubDetail(detail: Record<string, unknown> | null | undefined): Record<string, unknown> | null {
  if (!detail) return null;
  const out: Record<string, unknown> = {};
  for (const [k, v] of Object.entries(detail)) {
    if (FORBIDDEN_DETAIL_KEYS.test(k)) continue;
    out[k] = v;
  }
  return out;
}

export async function writeAudit(db: Queryable, entry: AuditEntry): Promise<void> {
  await db.query(
    `INSERT INTO audit_log (actor_type, actor_id, action, object_type, object_id, detail)
     VALUES ($1, $2, $3, $4, $5, $6)`,
    [
      entry.actorType,
      entry.actorId ?? null,
      entry.action,
      entry.objectType ?? null,
      entry.objectId ?? null,
      scrubDetail(entry.detail),
    ],
  );
}
