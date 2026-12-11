import { useState } from 'react';
import { View } from 'react-native';
import { Button, Notice, StatTile, Text } from '@/components/ui';
import { GUEST_IMPORT_FIELDS, type GuestImportField } from '@event-pass/schema/constants';
import { getPref, setPref } from '@/lib/prefs';
import { saveCsv } from '@/lib/saveCsv';
import { useTheme } from '@/theme/ThemeProvider';
import { adminError, useAdmin } from './AdminProvider';
import { ColumnSelect, ConfirmButton, pickTextFile, Section, TableRow } from './parts';
import type { AdminEventSummary, ImportReport } from './types';

/**
 * Example file with every column the import understands, test data on example.com only.
 * `;` and UTF-8 with BOM, so German Excel opens it in columns with umlauts intact.
 */
function sampleCsv(days: string[]): string {
  const d1 = days[0] ?? '2027-02-24';
  const d2 = days[1] ?? d1;
  const rows = [
    ['external_id', 'email', 'first_name', 'last_name', 'company', 'companions', 'job_title', 'locale', 'segment', 'preferred_day'],
    ['LP-000001', 'max.muster@example.com', 'Max', 'Muster', 'Beispiel GmbH', '2', 'Head of Logistics', 'de', 'partner', d1],
    ['LP-000002', 'erika.musterfrau@example.com', 'Erika', 'Musterfrau', 'Muster & Söhne KG', '', 'Einkauf', 'de', 'customer', d2],
    ['LP-000003', 'jane.doe@example.com', 'Jane', 'Doe', 'Example Ltd', '0', 'Operations Manager', 'en', 'prospect', ''],
  ];
  return '\uFEFF' + rows.map((r) => r.join(';')).join('\r\n') + '\r\n';
}

const REASONS: Record<string, string> = {
  missing_email: 'Email is missing',
  invalid_email: 'Email is not valid',
  duplicate_in_file: 'Same email appears twice in the file',
  invalid_field: 'A field has an invalid value',
  external_id_conflict: 'This ID already belongs to another guest (different email)',
};

const LABELS: Record<GuestImportField, string> = {
  email: 'Email',
  first_name: 'First name',
  last_name: 'Last name',
  company: 'Company',
  companions: 'Companions',
  job_title: 'Job title',
  locale: 'Language (de/en)',
  segment: 'Segment',
  external_id: 'ID from the CRM',
  preferred_day: 'Preferred day',
};
/** The columns the client named; the rest are behind "More fields". */
const MAIN_FIELDS: GuestImportField[] = ['email', 'first_name', 'last_name', 'company', 'companions'];
const MORE_FIELDS = GUEST_IMPORT_FIELDS.filter((f) => !MAIN_FIELDS.includes(f));

type Columns = Record<GuestImportField, number | null>;
interface Preview {
  headers: string[];
  rows_total: number;
  sample: string[][];
  suggested: Columns;
}

/** The last mapping per event, by header name: the next export with the same columns needs no clicks. */
const prefKey = (eventId: string) => `import_columns_${eventId}`;

async function rememberedColumns(eventId: string, headers: string[]): Promise<Partial<Columns>> {
  try {
    const saved = JSON.parse((await getPref(prefKey(eventId))) ?? '{}') as Record<string, string>;
    const out: Partial<Columns> = {};
    for (const [field, name] of Object.entries(saved)) {
      const idx = headers.indexOf(name);
      if (idx >= 0 && (GUEST_IMPORT_FIELDS as readonly string[]).includes(field)) out[field as GuestImportField] = idx;
    }
    return out;
  } catch {
    return {};
  }
}

/**
 * Guest import: choose the CSV -> match its columns to the guest fields (the CRM export decides
 * the column names) -> check (dry run, nothing saved) -> Import. Re-importing the same guests at
 * any time is safe: the email is the key, links and bookings stay (briefing 4.6, update 2026-12-10).
 */
export function ImportTab({ summary, reload }: { summary: AdminEventSummary; reload: () => Promise<void> }) {
  const { theme } = useTheme();
  const { adminFetch, can } = useAdmin();
  const eventId = summary.event.id;
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [columns, setColumns] = useState<Columns | null>(null);
  const [showMore, setShowMore] = useState(false);
  const [check, setCheck] = useState<ImportReport | null>(null);
  const [done, setDone] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = (f: { name: string; text: string }, cols: Columns, dryRun: boolean) =>
    adminFetch<ImportReport>(
      `/v1/admin/events/${eventId}/guests:import?dry_run=${dryRun}&filename=${encodeURIComponent(f.name.slice(0, 200))}` +
        `&columns=${encodeURIComponent(JSON.stringify(cols))}`,
      { method: 'POST', rawBody: f.text, headers: { 'Content-Type': 'text/csv' } },
    );

  const choose = async () => {
    const f = await pickTextFile();
    if (!f) return;
    setFile(f);
    setPreview(null);
    setColumns(null);
    setCheck(null);
    setDone(null);
    setError(null);
    setBusy(true);
    try {
      const p = await adminFetch<Preview>(`/v1/admin/events/${eventId}/guests:preview`, {
        method: 'POST', rawBody: f.text, headers: { 'Content-Type': 'text/csv' },
      });
      const remembered = await rememberedColumns(eventId, p.headers);
      const cols = { ...p.suggested, ...remembered };
      setPreview(p);
      setColumns(cols);
      setShowMore(MORE_FIELDS.some((k) => cols[k] !== null));
    } catch (e) {
      setError(adminError(e));
    } finally {
      setBusy(false);
    }
  };

  const setColumn = (field: GuestImportField, idx: number | null) => {
    setColumns((c) => (c ? { ...c, [field]: idx } : c));
    setCheck(null); // a new mapping needs a new check
  };

  const runCheck = async () => {
    if (!file || !columns) return;
    setError(null);
    setBusy(true);
    try {
      setCheck(await send(file, columns, true));
    } catch (e) {
      setError(adminError(e));
    } finally {
      setBusy(false);
    }
  };

  const runImport = async () => {
    if (!file || !columns || !preview) return;
    setError(null);
    try {
      const r = await send(file, columns, false);
      const names: Record<string, string> = {};
      for (const f of GUEST_IMPORT_FIELDS) if (columns[f] !== null) names[f] = preview.headers[columns[f]!] ?? '';
      await setPref(prefKey(eventId), JSON.stringify(names));
      setDone(r);
      setCheck(null);
      setPreview(null);
      await reload();
    } catch (e) {
      setError(adminError(e));
    }
  };

  if (!can('guests:write')) return <Notice tone="info">This API key cannot import guests (scope guests:write).</Notice>;

  const willChange = check ? check.created + check.updated : 0;
  const example = (idx: number | null) => (idx === null || !preview ? undefined : preview.sample.find((r) => r[idx])?.[idx]);
  const duplicates = columns
    ? GUEST_IMPORT_FIELDS.filter((f) => columns[f] !== null && GUEST_IMPORT_FIELDS.some((o) => o !== f && columns[o] === columns[f]))
    : [];
  return (
    <View style={{ gap: theme.space(2) }}>
      <Section
        title="Import guests from CSV"
        sub="Step 1: choose the file. You then match its columns; nothing is saved until you press Import."
      >
        <Text variant="muted">
          Any column names work, e.g. a CRM export. Email is required. Separator ; or , · UTF-8.
          Import again at any time: guests are matched by email, keep their personal link and booking, and are never added twice.
        </Text>
        <View style={{ flexDirection: 'row', gap: theme.space(1), flexWrap: 'wrap' }}>
          <Button label={file ? 'Choose another file' : 'Choose CSV file'} icon="plus" onPress={() => void choose()} busy={busy && !preview} />
          <Button
            label="Download sample CSV"
            icon="download"
            variant="secondary"
            onPress={() => void saveCsv('guest-import-sample.csv', sampleCsv(summary.days.map((d) => d.day)))}
          />
        </View>
        {file ? <Text variant="muted">{`File: ${file.name}`}</Text> : null}
      </Section>

      {error ? <Notice tone="danger">{error}</Notice> : null}

      {preview && columns ? (
        <Section
          title="Step 2: match the columns"
          sub={`${preview.rows_total} row(s) found. Choose which column of your file holds each field. Unused columns are ignored.`}
        >
          <View style={{ gap: theme.space(1.25) }}>
            {(showMore ? [...MAIN_FIELDS, ...MORE_FIELDS] : MAIN_FIELDS).map((f) => (
              <ColumnSelect
                key={f}
                label={LABELS[f]}
                required={f === 'email'}
                value={columns[f]}
                options={preview.headers}
                example={example(columns[f])}
                onChange={(v) => setColumn(f, v)}
              />
            ))}
          </View>
          <Text variant="muted">
            {`Companions: how many people this guest may bring (0–${summary.event.companions_max}). Empty uses the event setting (${summary.event.companions_max}).`}
          </Text>
          {!showMore ? (
            <View style={{ flexDirection: 'row' }}>
              <Button label="More fields" variant="secondary" icon="plus" onPress={() => setShowMore(true)} />
            </View>
          ) : null}
          {duplicates.length > 0 ? (
            <Notice tone="warning">{`One column is chosen for several fields: ${duplicates.map((f) => LABELS[f]).join(', ')}.`}</Notice>
          ) : null}
          <View style={{ flexDirection: 'row' }}>
            <Button
              label="Check file"
              icon="check"
              onPress={() => void runCheck()}
              busy={busy}
              disabled={columns.email === null}
            />
          </View>
        </Section>
      ) : null}

      {check ? (
        <Section title="Step 3: check result" sub="Nothing has been saved yet.">
          <Report r={check} />
          {check.rejected > 0 ? (
            <Notice tone="warning">
              {`${check.rejected} row(s) will be skipped. Fix them in the file and choose it again, or import the valid rows now.`}
            </Notice>
          ) : null}
          {willChange > 0 ? (
            <ConfirmButton
              label={`Import ${willChange} guest(s)`}
              question={`Save ${check.created} new and ${check.updated} updated guest(s) now?`}
              confirmLabel="Yes, import"
              variant="primary"
              icon="check"
              onConfirm={runImport}
            />
          ) : (
            <Notice tone="info">Nothing to import: all valid rows are already on the guest list unchanged.</Notice>
          )}
        </Section>
      ) : null}

      {done ? (
        <Section title="Import finished" sub={`File ${file?.name ?? ''} was saved.`}>
          <Notice tone="ok">{`${done.created} new, ${done.updated} updated, ${done.rejected} skipped.`}</Notice>
          <Report r={done} />
          <Text variant="muted">Next: export the invitation links (Export tab) for the mail merge. The column choice is remembered for the next import.</Text>
        </Section>
      ) : null}
    </View>
  );
}

function Report({ r }: { r: ImportReport }) {
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.space(1.5) }}>
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space(1.5) }}>
        <StatTile label="ROWS" value={String(r.rows_total)} />
        <StatTile tone="ok" label="NEW" value={String(r.created)} />
        <StatTile tone="primary" label="UPDATED" value={String(r.updated)} />
        <StatTile label="UNCHANGED" value={String(r.unchanged ?? 0)} />
        <StatTile label="SKIPPED" value={String(r.rejected)} />
      </View>
      {r.rejects.length > 0 ? (
        <View role="table">
          <TableRow header widths={[0.6, 3, 1.4]} cells={['Row', 'Problem', 'Field']} />
          {r.rejects.slice(0, 200).map((x) => (
            <TableRow key={`${x.row}-${x.reason}-${x.field ?? ''}`} widths={[0.6, 3, 1.4]} cells={[String(x.row), REASONS[x.reason] ?? x.reason, x.field ? (LABELS[x.field as GuestImportField] ?? x.field) : '']} />
          ))}
          {r.rejects.length > 200 ? <Text variant="muted">{`… and ${r.rejects.length - 200} more.`}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}
