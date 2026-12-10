import { useState } from 'react';
import { View } from 'react-native';
import { Button, Choice, Notice } from '@/components/ui';
import { saveCsv } from '@/lib/saveCsv';
import { useTheme } from '@/theme/ThemeProvider';
import { adminError, useAdmin } from './AdminProvider';
import { Section } from './parts';
import type { AdminEventSummary } from './types';

type Sep = 'semicolon' | 'comma';

/** CSV downloads: registrations (any time) and invitation links (for the customer's mail merge). */
export function ExportTab({ summary }: { summary: AdminEventSummary }) {
  const { theme } = useTheme();
  const { adminFetch, can } = useAdmin();
  const ev = summary.event;
  const [sep, setSep] = useState<Sep>('semicolon');
  const [busy, setBusy] = useState<string | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);

  const download = async (kind: 'registrations' | 'links') => {
    setBusy(kind);
    setMsg(null);
    try {
      const csv = await adminFetch<string>(`/v1/admin/events/${ev.id}/export/${kind}.csv?sep=${sep}`, { text: true });
      const stamp = new Date().toISOString().slice(0, 10);
      await saveCsv(`${kind}-${ev.slug}-${stamp}.csv`, csv);
      setMsg({ tone: 'ok', text: kind === 'links'
        ? 'Invitation links downloaded. The file contains personal links: share it only through a secure channel and delete it after the mail merge.'
        : 'Registrations downloaded.' });
    } catch (e) {
      setMsg({ tone: 'danger', text: adminError(e) });
    } finally {
      setBusy(null);
    }
  };

  return (
    <View style={{ gap: theme.space(2) }}>
      <Section title="File format" sub="Choose what your spreadsheet program expects.">
        <Choice<Sep>
          label="Separator"
          value={sep}
          onChange={setSep}
          options={[
            { value: 'semicolon', label: 'Semicolon ( ; )', detail: 'Excel in German (default)' },
            { value: 'comma', label: 'Comma ( , )', detail: 'Excel in English, Google Sheets, Numbers' },
          ]}
        />
      </Section>
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      <Section title="Registrations and check-ins" sub="One row per guest: booking, day, places and check-in time. Available at any time.">
        {can('exports:read') ? (
          <Button label="Download registrations.csv" icon="download" busy={busy === 'registrations'} onPress={() => void download('registrations')} />
        ) : (
          <Notice tone="info">This API key cannot export (scope exports:read).</Notice>
        )}
      </Section>
      <Section title="Invitation links" sub="Personal link and code per guest, for the mail merge of the invitation emails. Confidential.">
        {can('links:read') ? (
          <Button label="Download links.csv" icon="download" variant="secondary" busy={busy === 'links'} onPress={() => void download('links')} />
        ) : (
          <Notice tone="info">This API key cannot export links (scope links:read).</Notice>
        )}
      </Section>
    </View>
  );
}
