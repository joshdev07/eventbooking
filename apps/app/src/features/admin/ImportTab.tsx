import { useState } from 'react';
import { View } from 'react-native';
import { Button, Notice, StatTile, Text } from '@/components/ui';
import { saveCsv } from '@/lib/saveCsv';
import { useTheme } from '@/theme/ThemeProvider';
import { adminError, useAdmin } from './AdminProvider';
import { ConfirmButton, pickTextFile, Section, TableRow } from './parts';
import type { AdminEventSummary, ImportReport } from './types';

/**
 * Example file with every column the import understands, test data on example.com only.
 * `;` and UTF-8 with BOM, so German Excel opens it in columns with umlauts intact.
 */
function sampleCsv(days: string[]): string {
  const d1 = days[0] ?? '2027-02-24';
  const d2 = days[1] ?? d1;
  const rows = [
    ['external_id', 'email', 'first_name', 'last_name', 'company', 'job_title', 'locale', 'segment', 'preferred_day'],
    ['LP-000001', 'max.muster@example.com', 'Max', 'Muster', 'Beispiel GmbH', 'Head of Logistics', 'de', 'partner', d1],
    ['LP-000002', 'erika.musterfrau@example.com', 'Erika', 'Musterfrau', 'Muster & Söhne KG', 'Einkauf', 'de', 'customer', d2],
    ['LP-000003', 'jane.doe@example.com', 'Jane', 'Doe', 'Example Ltd', 'Operations Manager', 'en', 'prospect', ''],
  ];
  return '﻿' + rows.map((r) => r.join(';')).join('\r\n') + '\r\n';
}

const REASONS: Record<string, string> = {
  missing_email: 'Email is missing',
  invalid_email: 'Email is not valid',
  duplicate_in_file: 'Same guest appears twice in the file',
  invalid_field: 'A field has an invalid value',
  email_conflict: 'Email already belongs to another guest (different ID)',
};

/**
 * Guest import in two steps: choose the CSV -> automatic check (dry run, nothing saved) with a
 * plain report -> "Import" saves it. Same endpoint and rules as the CLI (briefing 4.6).
 */
export function ImportTab({ summary, reload }: { summary: AdminEventSummary; reload: () => Promise<void> }) {
  const { theme } = useTheme();
  const { adminFetch, can } = useAdmin();
  const eventId = summary.event.id;
  const [file, setFile] = useState<{ name: string; text: string } | null>(null);
  const [check, setCheck] = useState<ImportReport | null>(null);
  const [done, setDone] = useState<ImportReport | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const send = (f: { name: string; text: string }, dryRun: boolean) =>
    adminFetch<ImportReport>(
      `/v1/admin/events/${eventId}/guests:import?dry_run=${dryRun}&filename=${encodeURIComponent(f.name.slice(0, 200))}`,
      { method: 'POST', rawBody: f.text, headers: { 'Content-Type': 'text/csv' } },
    );

  const choose = async () => {
    const f = await pickTextFile();
    if (!f) return;
    setFile(f);
    setCheck(null);
    setDone(null);
    setError(null);
    setBusy(true);
    try {
      setCheck(await send(f, true));
    } catch (e) {
      setError(adminError(e));
    } finally {
      setBusy(false);
    }
  };

  const runImport = async () => {
    if (!file) return;
    setError(null);
    try {
      const r = await send(file, false);
      setDone(r);
      setCheck(null);
      await reload();
    } catch (e) {
      setError(adminError(e));
    }
  };

  if (!can('guests:write')) return <Notice tone="info">This API key cannot import guests (scope guests:write).</Notice>;

  const willChange = check ? check.created + check.updated : 0;
  return (
    <View style={{ gap: theme.space(2) }}>
      <Section
        title="Import guests from CSV"
        sub="Step 1: choose the file. It is checked first; nothing is saved until you press Import."
      >
        <Text variant="muted">
          Columns: email (required), first_name, last_name, company, job_title, locale (de/en), segment, external_id, preferred_day (YYYY-MM-DD).
          Separator ; or , · UTF-8. Guests already on the list are updated and keep their personal link.
        </Text>
        <View style={{ flexDirection: 'row', gap: theme.space(1), flexWrap: 'wrap' }}>
          <Button label={file ? 'Choose another file' : 'Choose CSV file'} icon="plus" onPress={() => void choose()} busy={busy} />
          <Button
            label="Download sample CSV"
            icon="download"
            variant="secondary"
            onPress={() => void saveCsv('guest-import-sample.csv', sampleCsv(summary.days.map((d) => d.day)))}
          />
        </View>
        <Text variant="muted">The sample shows the expected columns with three example guests. Replace them with the real guests, keep the first line.</Text>
        {file ? <Text variant="muted">{`File: ${file.name}`}</Text> : null}
      </Section>

      {error ? <Notice tone="danger">{error}</Notice> : null}

      {check ? (
        <Section title="Step 2: check result" sub="Nothing has been saved yet.">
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
          <Text variant="muted">Next: export the invitation links (Export tab) for the mail merge.</Text>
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
            <TableRow key={`${x.row}-${x.reason}-${x.field ?? ''}`} widths={[0.6, 3, 1.4]} cells={[String(x.row), REASONS[x.reason] ?? x.reason, x.field ?? '']} />
          ))}
          {r.rejects.length > 200 ? <Text variant="muted">{`… and ${r.rejects.length - 200} more.`}</Text> : null}
        </View>
      ) : null}
    </View>
  );
}
