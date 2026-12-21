import { useCallback, useEffect, useRef, useState } from 'react';
import { useWindowDimensions, View } from 'react-native';
import { Badge, Button, EmptyState, Loading, Notice, Text, TextField } from '@/components/ui';
import { formatDay, fullName } from '@/lib/format';
import { useTheme } from '@/theme/ThemeProvider';
import { adminError, useAdmin } from './AdminProvider';
import { Chips, copyText, Section, TableRow, useToast } from './parts';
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

  // Link and code are copied separately: a link with the code pasted after it opened a "not found" page.
  // Each guest's link is loaded once and kept, so a second copy is instant; the first one hands the
  // clipboard a promise during the click (browsers refuse clipboard writes after waiting).
  const links = useRef(new Map<string, Promise<AdminGuestLink>>());
  const { toast, show } = useToast();
  const linkOf = (g: AdminGuestRow) => {
    let p = links.current.get(g.guest_id);
    if (!p) {
      p = adminFetch<AdminGuestLink>(`/v1/admin/events/${eventId}/guests/${g.guest_id}/link`);
      p.catch(() => links.current.delete(g.guest_id));
      links.current.set(g.guest_id, p);
    }
    return p;
  };
  const copyPersonal = async (g: AdminGuestRow, what: 'link' | 'code') => {
    setLinkMsg(null);
    const value = linkOf(g).then((l) => (what === 'link' ? l.invite_link : l.invite_code));
    const who = fullName(g) || g.email;
    try {
      const ok = await copyText(value);
      if (ok) show(`${what === 'link' ? 'Link' : 'Code'} for ${who} copied`);
      else {
        // Clipboard blocked by the browser: show the value so it can be copied by hand.
        setLinkMsg(`${what === 'link' ? 'Link' : 'Code'} for ${who}: ${await value}`);
        show('Could not copy, see the box above', 'danger');
      }
    } catch (e) {
      setLinkMsg(adminError(e));
      show('Could not copy', 'danger');
    }
  };
  const { width } = useWindowDimensions();
  const wide = width >= 960;
  const dayText = (g: AdminGuestRow) => (g.day ? formatDay(g.day, 'en').replace(/^\w+, /, '') : '—');
  const actions = (g: AdminGuestRow) =>
    can('links:read') ? (
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space(0.5) }}>
        <Button label="Copy link" variant="secondary" icon="ticket" onPress={() => void copyPersonal(g, 'link')} style={{ minHeight: 40, paddingHorizontal: theme.space(1.25) }} />
        <Button label="Copy code" variant="secondary" icon="key" onPress={() => void copyPersonal(g, 'code')} style={{ minHeight: 40, paddingHorizontal: theme.space(1.25) }} />
      </View>
    ) : null;

  if (!can('guests:read')) return <Notice tone="info">This API key cannot read guests (scope guests:read).</Notice>;

  const widths = [2.4, 2.6, 1.6, 0.7, 1.4, 3.4];
  return (
    <View style={{ gap: theme.space(2) }}>
      {toast}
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
        <Section title={`${rows.length}${next ? '+' : ''} ${rows.length === 1 && !next ? 'guest' : 'guests'}`}>
          {wide ? (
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
                    dayText(g),
                    g.party_size ? String(g.party_size) : '—',
                    <View key="s" style={{ alignItems: 'flex-start' }}><Badge tone={STATUS[g.status].tone}>{STATUS[g.status].label}</Badge></View>,
                    <View key="a">{actions(g)}</View>,
                  ]}
                />
              ))}
            </View>
          ) : (
            // Narrow screens: one card per guest instead of a squeezed table.
            <View role="list" style={{ gap: theme.space(1) }}>
              {rows.map((g) => (
                <View
                  key={g.guest_id}
                  role="listitem"
                  style={{ gap: theme.space(0.75), paddingVertical: theme.space(1.5), borderBottomWidth: 1, borderColor: theme.colors.line }}
                >
                  <View style={{ flexDirection: 'row', alignItems: 'flex-start', justifyContent: 'space-between', gap: theme.space(1) }}>
                    <View style={{ flex: 1, minWidth: 0 }}>
                      <Text variant="label">{fullName(g) || '—'}</Text>
                      {g.company || g.external_id ? <Text variant="muted">{[g.company, g.external_id].filter(Boolean).join(' · ')}</Text> : null}
                    </View>
                    <Badge tone={STATUS[g.status].tone}>{STATUS[g.status].label}</Badge>
                  </View>
                  <Text numberOfLines={1}>{g.email}</Text>
                  {g.day ? (
                    <Text variant="muted">{`${dayText(g)} · ${g.party_size ?? 1} ${g.party_size === 1 ? 'place' : 'places'}`}</Text>
                  ) : null}
                  {actions(g)}
                </View>
              ))}
            </View>
          )}
          {next ? <Button label="Load more guests" variant="secondary" icon="users" busy={more} onPress={() => void loadMore()} /> : null}
        </Section>
      ) : null}
    </View>
  );
}
