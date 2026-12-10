/**
 * Column mapping for the guest import (client update 2026-12-10): the CRM export decides its own
 * column names, so the admin picks on upload which column is email, first name, and so on.
 * Columns are referenced by position, so duplicate or odd header names cannot break the mapping.
 */
import { z } from 'zod';
import { GUEST_IMPORT_FIELDS, type GuestImportField } from '@event-pass/schema/constants';
import { ApiError } from './errors.js';
import { detectDelimiter, parseRecords } from './csv.js';

export interface CsvTable {
  /** Header cells as written in the file (trimmed). */
  headers: string[];
  records: string[][];
}

export type ColumnMap = Partial<Record<GuestImportField, number>>;

export function readCsvTable(input: string): CsvTable {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const [header = [], ...records] = parseRecords(text, detectDelimiter(text));
  return { headers: header.map((h) => h.trim()), records };
}

const norm = (s: string) =>
  s.toLowerCase().replace(/ä/g, 'ae').replace(/ö/g, 'oe').replace(/ü/g, 'ue').replace(/ß/g, 'ss').replace(/[^a-z0-9]/g, '');

/** Usual names in German and English CRM exports (Dynamics included), compared normalised. */
const SYNONYMS: Record<GuestImportField, string[]> = {
  email: ['email', 'emailaddress', 'emailaddress1', 'emailadresse', 'mail', 'mailadresse', 'primaryemail'],
  first_name: ['firstname', 'vorname', 'givenname', 'forename'],
  last_name: ['lastname', 'nachname', 'surname', 'familyname', 'familienname'],
  company: ['company', 'companyname', 'firma', 'firmenname', 'unternehmen', 'organisation', 'organization', 'account', 'accountname', 'parentcustomerid'],
  companions: ['companions', 'companionsmax', 'begleitpersonen', 'anzahlbegleitpersonen', 'begleitung', 'begleiter', 'plusones', 'additionalguests'],
  job_title: ['jobtitle', 'position', 'funktion', 'berufsbezeichnung', 'role'],
  locale: ['locale', 'language', 'sprache', 'preferredlanguage'],
  segment: ['segment', 'category', 'kategorie', 'zielgruppe'],
  external_id: ['externalid', 'id', 'contactid', 'kontaktid', 'crmid'],
  preferred_day: ['preferredday', 'wunschtag'],
};

/** Best guess per field; each column is suggested at most once. */
export function suggestColumns(headers: string[]): Record<GuestImportField, number | null> {
  const normed = headers.map(norm);
  const used = new Set<number>();
  const out = {} as Record<GuestImportField, number | null>;
  for (const f of GUEST_IMPORT_FIELDS) {
    const idx = normed.findIndex((h, i) => !used.has(i) && h !== '' && SYNONYMS[f].includes(h));
    out[f] = idx >= 0 ? idx : null;
    if (idx >= 0) used.add(idx);
  }
  return out;
}

const ColumnMapSchema = z.partialRecord(z.enum(GUEST_IMPORT_FIELDS), z.number().int().min(0).nullable());

/** Parses the `columns` query value: JSON `{ "email": 3, "first_name": 0, ... }` (positions, 0-based). */
export function parseColumnMap(raw: string, headerCount: number): ColumnMap {
  let json: unknown;
  try {
    json = JSON.parse(raw);
  } catch {
    throw new ApiError(400, 'validation_failed', 'columns must be JSON, e.g. {"email":0}.');
  }
  const parsed = ColumnMapSchema.safeParse(json);
  if (!parsed.success) throw new ApiError(400, 'validation_failed', 'columns maps guest fields to column positions.');
  const map: ColumnMap = {};
  for (const [field, idx] of Object.entries(parsed.data) as [GuestImportField, number | null][]) {
    if (idx === null) continue;
    if (idx >= headerCount) throw new ApiError(400, 'validation_failed', `Column ${idx + 1} does not exist in the file.`);
    map[field] = idx;
  }
  if (map.email === undefined) throw new ApiError(400, 'validation_failed', 'Choose the column that holds the email address.');
  return map;
}

/** Turns file rows into import rows keyed by guest field. Unmapped columns are ignored. */
export function applyColumns(records: string[][], map: ColumnMap): Record<string, string>[] {
  const entries = Object.entries(map) as [GuestImportField, number][];
  return records.map((r) => Object.fromEntries(entries.map(([field, idx]) => [field, (r[idx] ?? '').trim()])));
}
