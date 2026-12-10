import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Badge, Button, EmptyState, Loading, Notice, Text, TextField } from '@/components/ui';
import { formatDay, fullName } from '@/lib/format';
import { useTheme } from '@/theme/ThemeProvider';
import { adminError, useAdmin } from './AdminProvider';
import { Chips, copyText, Section, TableRow } from './parts';
import type { AdminEventSummary, AdminGuestLink, AdminGuestPage, AdminGuestRow } from './types';

const PAGE = 50;
type Status = 'all' | AdminGuestRow['status'];

const STATUS: Record<AdminGuestRow['status'], { label: string; tone: 'ok' | 'primary' | 'danger' | 'neutral' }> = {
  checked_in: { label: 'Checked in', tone: 'ok' },
  confirmed: { label: 'Registered', tone: 'primary' },
  cancelled: { label: 'Cancelled', tone: 'danger' },
  not_registered: { label: 'Not registered', tone: 'neutral' },
};

/** Guest list A-Z with search, filters, paging and "copy personal link" for support calls. */
export function GuestsTab({ summary }: { summary: AdminEventSummary }) {
  const { theme } = useTheme();
  const { adminFetch, can } = useAdmin();
  const eventId = summary.event.id;
  const [q, setQ] = useState('');
  const [day, setDay] = useState<string>('all');
  const [status, setStatus] = useState<Status>('all');
  const [rows, setRows] = useState<AdminGuestRow[] | null>(null);
  const [next, setNext] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [more, setMore] = useState(false);
  const [linkMsg, setLinkMsg] = useState<string | null>(null);
  const seq = useRef(0);

  const path = useCallback(
    (cursor?: string) => {
      const p = new URLSearchParams({ limit: String(PAGE) });
      if (q.trim().length >= 2) p.set('q', q.trim());
      if (day !== 'all') p.set('event_day_id', day);
      if (status !== 'all') p.set('status', status);
      if (cursor) p.set('cursor', cursor);
      return `/v1/admin/events/${eventId}/guest-list?${p.toString()}`;
    },
    [eventId, q, day, status],
  );

  useEffect(() => {
    if (!can('guests:read') || q.trim().length === 1) return;
    const mine = ++seq.current;
    const id = setTimeout(async () => {
      try {
        const r = await adminFetch<AdminGuestPage>(path());
        if (mine !== seq.current) return;
        setRows(r.items);
        setNext(r.next_cursor);
        setError(null);
      } catch (e) {
        if (mine === seq.current) setError(adminError(e));
      }
    }, 300);
    return () => clearTimeout(id);
  }, [adminFetch, path, can, q]);

  const loadMore = async () => {
    if (!next) return;
    const mine = seq.current;
    setMore(true);
    try {
      const r = await adminFetch<AdminGuestPage>(path(next));
      if (mine !== seq.current) return;
      setRows((prev) => {
        const seen = new Set((prev ?? []).map((g) => g.guest_id));
        return [...(prev ?? []), ...r.items.filter((g) => !seen.has(g.guest_id))];
      });
      setNext(r.next_cursor);
    } catch (e) {
      setError(adminError(e));
    } finally {
      setMore(false);
    }
  };

  const copyLink = async (g: AdminGuestRow) => {
    setLinkMsg(null);
    try {
      const l = await adminFetch<AdminGuestLink>(`/v1/admin/events/${eventId}/guests/${g.guest_id}/link`);
      const ok = await copyText(`${l.invite_link}\nCode: ${l.invite_code}`);
      setLinkMsg(ok
        ? `Personal link and code for ${fullName(g) || g.email} copied. Send it only to the guest's own email address.`
        : `Link for ${fullName(g) || g.email}: ${l.invite_link} (code ${l.invite_code})`);
    } catch (e) {
      setLinkMsg(adminError(e));
    }
  };

  if (!can('guests:read')) return <Notice tone="info">This API key cannot read guests (scope guests:read).</Notice>;

  const widths = [3, 3, 2.2, 0.8, 1.6, 1.6];
  return (
    <View style={{ gap: theme.space(2) }}>
      <Section title="Guests" sub="All guests A–Z. Search by name, email, company or ID.">
        <TextField label="Search" value={q} onChangeText={setQ} placeholder="At least 2 characters" autoCorrect={false} autoComplete="off" />
        <Chips
          label="Day"
          value={day}
          onChange={setDay}
          options={[{ value: 'all', label: 'All days' }, ...summary.days.map((d) => ({ value: d.event_day_id, label: formatDay(d.day, 'en') }))]}
        />
        <Chips<Status>
          label="Status"
          value={status}
          onChange={setStatus}
          options={[
            { value: 'all', label: 'All' },
            { value: 'confirmed', label: 'Registered, not yet checked in' },
            { value: 'checked_in', label: 'Checked in' },
            { value: 'not_registered', label: 'Not registered' },
            { value: 'cancelled', label: 'Cancelled' },
          ]}
        />
      </Section>

      {error ? <Notice tone="danger">{error}</Notice> : null}
      {linkMsg ? <Notice tone="info">{linkMsg}</Notice> : null}
      {!rows && !error ? <Loading label="Loading guests…" /> : null}
      {rows && rows.length === 0 ? <EmptyState icon="search" title="No guests found" /> : null}
      {rows && rows.length > 0 ? (
        <Section title={`${rows.length}${next ? '+' : ''} guests`}>
          <View role="table">
            <TableRow header widths={widths} cells={['Name / company', 'Email', 'Day', 'Places', 'Status', '']} />
            {rows.map((g) => (
              <TableRow
                key={g.guest_id}
                widths={widths}
                cells={[
                  <View key="n">
                    <Text variant="label">{fullName(g) || '—'}</Text>
                    {g.company || g.external_id ? <Text variant="muted">{[g.company, g.external_id].filter(Boolean).join(' · ')}</Text> : null}
                  </View>,
                  <Text key="e" numberOfLines={1}>{g.email}</Text>,
                  g.day ? formatDay(g.day, 'en').replace(/^\w+, /, '') : '—',
                  g.party_size ? String(g.party_size) : '—',
                  <Badge key="s" tone={STATUS[g.status].tone}>{STATUS[g.status].label}</Badge>,
                  can('links:read') ? <Button key="l" label="Copy link" variant="ghost" icon="ticket" onPress={() => void copyLink(g)} /> : '',
                ]}
              />
            ))}
          </View>
          {next ? <Button label="Load more guests" variant="secondary" icon="users" busy={more} onPress={() => void loadMore()} /> : null}
        </Section>
      ) : null}
    </View>
  );
}
