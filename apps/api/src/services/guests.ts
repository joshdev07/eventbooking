/**
 * Guest import (bulk upsert), briefing 4.6 and T-01/T-02.
 * Upsert key: email, case insensitive (client decision 2026-12-10, D2). Re-imports work at any
 * time up to the event: existing guests keep their invite token, code and booking. external_id
 * is stored as data only. Rejects are reported per row, never dropped silently.
 */
import { GuestImportRow } from '@event-pass/schema';
import { GUEST_IMPORT_FIELDS, type GuestImportField } from '@event-pass/schema/constants';
import type { Db, DbClient } from '../db.js';
import { writeAudit } from '../lib/audit.js';
import { ApiError } from '../lib/errors.js';
import { uuidv7 } from '../lib/ids.js';
import { writeOutbox } from '../lib/outbox.js';
import { newInviteCode, newToken } from '../lib/tokens.js';
import type { Actor } from './events.js';

export type RejectReason = 'missing_email' | 'invalid_email' | 'duplicate_in_file' | 'invalid_field' | 'external_id_conflict';

export interface ImportReport {
  batch_id: string | null;
  dry_run: boolean;
  rows_total: number;
  created: number;
  updated: number;
  unchanged: number;
  rejected: number;
  rejects: { row: number; reason: RejectReason; field?: string }[];
}

const FIELDS = GUEST_IMPORT_FIELDS;
type Field = GuestImportField;
type CleanRow = Record<Field, string | null>;

interface ExistingGuest extends CleanRow {
  id: string;
}

/** Trim strings, turn empty strings into null, keep only known fields. */
function clean(raw: unknown): Record<string, string | null> {
  const out: Record<string, string | null> = {};
  if (!raw || typeof raw !== 'object') return out;
  for (const f of FIELDS) {
    const v = (raw as Record<string, unknown>)[f];
    if (v === undefined || v === null) out[f] = null;
    else {
      const s = String(v).trim();
      out[f] = s === '' ? null : s;
    }
  }
  if (out.locale) out.locale = out.locale.toLowerCase();
  if (out.email) out.email = out.email.toLowerCase();
  // "02" and "2" are the same value; keeps re-imports "unchanged".
  if (out.companions && /^\d+$/.test(out.companions)) out.companions = String(Number(out.companions));
  return out;
}

export function guestPayload(g: Partial<CleanRow>): Record<string, unknown> {
  return {
    external_id: g.external_id ?? null,
    email: g.email ?? null,
    first_name: g.first_name ?? null,
    last_name: g.last_name ?? null,
    company: g.company ?? null,
    job_title: g.job_title ?? null,
    segment: g.segment ?? null,
    locale: g.locale ?? null,
    companions: g.companions != null ? Number(g.companions) : null,
  };
}

export async function importGuests(
  db: Db,
  eventId: string,
  rawRows: unknown[],
  opts: { dryRun: boolean; source: 'csv' | 'api'; filename?: string | null; actor: Actor },
): Promise<ImportReport> {
  const client = await db.connect();
  try {
    await client.query('BEGIN');
    // Serialise imports per event so two parallel imports cannot create the same guest twice.
    const ev = await client.query('SELECT id FROM events WHERE id = $1 FOR UPDATE', [eventId]);
    if (!ev.rowCount) throw new ApiError(404, 'not_found', 'Event not found.');
    const report = await runImport(client, eventId, rawRows, opts);
    await client.query(opts.dryRun ? 'ROLLBACK' : 'COMMIT');
    return report;
  } catch (err) {
    await client.query('ROLLBACK').catch(() => undefined);
    throw err;
  } finally {
    client.release();
  }
}

async function runImport(
  c: DbClient,
  eventId: string,
  rawRows: unknown[],
  opts: { dryRun: boolean; source: 'csv' | 'api'; filename?: string | null; actor: Actor },
): Promise<ImportReport> {
  const existing = await c.query<ExistingGuest>(
    `SELECT id, external_id, email::text AS email, first_name, last_name, company, job_title, locale, segment,
            to_char(preferred_day, 'YYYY-MM-DD') AS preferred_day, companions_max::text AS companions
     FROM guests WHERE event_id = $1`,
    [eventId],
  );
  const byEmail = new Map<string, ExistingGuest>();
  const byExternal = new Map<string, ExistingGuest>();
  for (const g of existing.rows) {
    byEmail.set((g.email ?? '').toLowerCase(), g);
    if (g.external_id) byExternal.set(g.external_id, g);
  }
  const codes = new Set(
    // Across all events, so a code entered in the app (without event) finds exactly one guest.
    (await c.query<{ invite_code: string }>('SELECT invite_code FROM guests')).rows.map((r) => r.invite_code),
  );

  const report: ImportReport = {
    batch_id: null, dry_run: opts.dryRun, rows_total: rawRows.length,
    created: 0, updated: 0, unchanged: 0, rejected: 0, rejects: [],
  };
  const perRow: { row: number; result: string; reason?: string }[] = [];
  const seenEmail = new Set<string>();
  const seenExternal = new Set<string>();

  const reject = (row: number, reason: RejectReason, field?: string) => {
    report.rejected++;
    report.rejects.push(field ? { row, reason, field } : { row, reason });
    perRow.push({ row, result: 'rejected', reason });
  };

  for (let i = 0; i < rawRows.length; i++) {
    const rowNo = i + 1;
    const r = clean(rawRows[i]);
    if (!r.email) {
      reject(rowNo, 'missing_email');
      continue;
    }
    const parsed = GuestImportRow.safeParse(r);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const field = String(issue?.path[0] ?? '');
      if (field === 'email') reject(rowNo, 'invalid_email');
      else reject(rowNo, 'invalid_field', field);
      continue;
    }
    const g = r as CleanRow;
    const email = g.email!;
    if (seenEmail.has(email)) {
      reject(rowNo, 'duplicate_in_file');
      continue;
    }
    seenEmail.add(email);

    // The key is the email. external_id is data; it must not already belong to another guest.
    const match = byEmail.get(email);
    if (g.external_id) {
      const owner = byExternal.get(g.external_id);
      if ((owner && owner.id !== match?.id) || seenExternal.has(g.external_id)) {
        reject(rowNo, 'external_id_conflict');
        continue;
      }
      seenExternal.add(g.external_id);
    }

    if (match) {
      // Only fields present in the row overwrite; a column left empty keeps the stored value.
      const next: CleanRow = { ...match };
      for (const f of FIELDS) if (g[f] !== null) next[f] = g[f];
      const changed = FIELDS.some((f) => (next[f] ?? null) !== (match![f] ?? null));
      if (!changed) {
        report.unchanged++;
        perRow.push({ row: rowNo, result: 'unchanged' });
        continue;
      }
      await c.query(
        `UPDATE guests SET external_id = $2, email = $3, first_name = $4, last_name = $5, company = $6, job_title = $7,
                locale = COALESCE($8, locale), segment = $9, preferred_day = $10, companions_max = $11, deleted_at = NULL
         WHERE id = $1`,
        [match.id, next.external_id, next.email, next.first_name, next.last_name, next.company, next.job_title,
          next.locale, next.segment, next.preferred_day, next.companions],
      );
      await writeOutbox(c, eventId, 'guest.updated', match.id, guestPayload(next));
      if (match.external_id && match.external_id !== next.external_id) byExternal.delete(match.external_id);
      Object.assign(match, next);
      if (next.external_id) byExternal.set(next.external_id, match);
      report.updated++;
      perRow.push({ row: rowNo, result: 'updated' });
      continue;
    }

    const id = uuidv7();
    let code = newInviteCode();
    while (codes.has(code)) code = newInviteCode();
    codes.add(code);
    await c.query(
      `INSERT INTO guests (id, event_id, external_id, email, first_name, last_name, company, job_title, locale, segment,
                           preferred_day, companions_max, invite_token, invite_code, source)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,COALESCE($9,'de'),$10,$11,$12,$13,$14,$15)`,
      [id, eventId, g.external_id, email, g.first_name, g.last_name, g.company, g.job_title, g.locale, g.segment,
        g.preferred_day, g.companions, newToken(), code, opts.source],
    );
    await writeOutbox(c, eventId, 'guest.created', id, guestPayload(g));
    const created: ExistingGuest = { ...g, id };
    byEmail.set(email, created);
    if (g.external_id) byExternal.set(g.external_id, created);
    report.created++;
    perRow.push({ row: rowNo, result: 'created' });
  }

  if (!opts.dryRun) {
    const batchId = uuidv7();
    await c.query(
      `INSERT INTO import_batches (id, event_id, source, filename, rows_total, rows_created, rows_updated, rows_rejected, report)
       VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9)`,
      [batchId, eventId, opts.source, opts.filename ?? null, report.rows_total, report.created, report.updated, report.rejected,
        JSON.stringify(perRow)],
    );
    await writeAudit(c, {
      ...opts.actor, action: 'guests.import', objectType: 'import_batch', objectId: batchId,
      detail: { source: opts.source, rows_total: report.rows_total, created: report.created, updated: report.updated, rejected: report.rejected },
    });
    report.batch_id = batchId;
  }
  return report;
}
