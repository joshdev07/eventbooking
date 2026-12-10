/**
 * CSV in and out (briefing 4.6).
 * In: UTF-8, BOM tolerated, `;` or `,` auto-detected from the header line, RFC 4180 quoting.
 * Out: UTF-8 with BOM, `;`, quoted when needed (Excel rules), formula injection guarded.
 */

export interface ParsedCsv {
  delimiter: ';' | ',';
  headers: string[];
  /** Data rows as objects keyed by normalised header (lower case, trimmed). */
  rows: Record<string, string>[];
}

export function detectDelimiter(text: string): ';' | ',' {
  let inQuotes = false;
  let semi = 0;
  let comma = 0;
  for (const ch of text) {
    if (ch === '"') inQuotes = !inQuotes;
    else if (!inQuotes && (ch === '\n' || ch === '\r')) break;
    else if (!inQuotes && ch === ';') semi++;
    else if (!inQuotes && ch === ',') comma++;
  }
  return semi >= comma && semi > 0 ? ';' : ',';
}

/** Parse into raw records (array of fields). Handles quotes, doubled quotes and newlines in quotes. */
export function parseRecords(text: string, delimiter: string): string[][] {
  const records: string[][] = [];
  let field = '';
  let record: string[] = [];
  let inQuotes = false;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') {
          field += '"';
          i++;
        } else {
          inQuotes = false;
        }
      } else {
        field += ch;
      }
      continue;
    }
    if (ch === '"' && field.length === 0) inQuotes = true;
    else if (ch === delimiter) {
      record.push(field);
      field = '';
    } else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && text[i + 1] === '\n') i++;
      record.push(field);
      records.push(record);
      record = [];
      field = '';
    } else {
      field += ch;
    }
  }
  if (field.length > 0 || record.length > 0) {
    record.push(field);
    records.push(record);
  }
  // Drop fully empty lines (e.g. trailing newline).
  return records.filter((r) => !(r.length === 1 && r[0]!.trim() === ''));
}

export function parseCsv(input: string): ParsedCsv {
  const text = input.charCodeAt(0) === 0xfeff ? input.slice(1) : input;
  const delimiter = detectDelimiter(text);
  const records = parseRecords(text, delimiter);
  const [headerRow, ...dataRows] = records;
  const headers = (headerRow ?? []).map((h) => h.trim().toLowerCase());
  const rows = dataRows.map((r) => {
    const obj: Record<string, string> = {};
    headers.forEach((h, idx) => {
      if (h) obj[h] = (r[idx] ?? '').trim();
    });
    return obj;
  });
  return { delimiter, headers, rows };
}

/** Prefix cells that a spreadsheet would treat as a formula (`=`, `+`, `-`, `@`, tab, CR) with `'`. */
export function guardFormula(value: string): string {
  return /^[=+\-@\t\r]/.test(value) ? `'${value}` : value;
}

function escapeCell(value: string, delimiter: string): string {
  const guarded = guardFormula(value);
  if (guarded.includes(delimiter) || guarded.includes('"') || guarded.includes('\n') || guarded.includes('\r')) {
    return `"${guarded.replace(/"/g, '""')}"`;
  }
  return guarded;
}

export type CsvSeparator = ';' | ',';

/**
 * `sep` query/flag value -> separator. Default `;` (briefing 4.6, German Excel). `comma` is for
 * spreadsheet apps set to English, which would otherwise show everything in one column.
 */
export function csvSeparator(sep: string | undefined): CsvSeparator {
  return sep === 'comma' ? ',' : ';';
}

export function toCsv(headers: string[], rows: (string | number | boolean | null | undefined)[][], delimiter: CsvSeparator = ';'): string {
  const lines = [headers.join(delimiter)];
  for (const row of rows) {
    lines.push(row.map((v) => escapeCell(v === null || v === undefined ? '' : String(v), delimiter)).join(delimiter));
  }
  return '﻿' + lines.join('\r\n') + '\r\n';
}
