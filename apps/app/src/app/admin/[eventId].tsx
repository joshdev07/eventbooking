import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { Badge, Button, Hero, HeroText, Loading, Notice } from '@/components/ui';
import { AdminFrame } from '@/features/admin/AdminFrame';
import { adminError, useAdmin } from '@/features/admin/AdminProvider';
import { ExportTab } from '@/features/admin/ExportTab';
import { GuestsTab } from '@/features/admin/GuestsTab';
import { ImportTab } from '@/features/admin/ImportTab';
import { OverviewTab } from '@/features/admin/OverviewTab';
import { Tabs } from '@/features/admin/parts';
import { TeamTab } from '@/features/admin/TeamTab';
import type { AdminEventSummary } from '@/features/admin/types';
import { formatDayRange } from '@/lib/format';
import { useTheme } from '@/theme/ThemeProvider';

type Tab = 'overview' | 'guests' | 'import' | 'export' | 'team';

const TABS: { value: Tab; label: string }[] = [
  { value: 'overview', label: 'Overview' },
  { value: 'guests', label: 'Guests' },
  { value: 'import', label: 'Import guests' },
  { value: 'export', label: 'Export' },
  { value: 'team', label: 'Door team PIN' },
];

/** /admin/{eventId}: event dashboard with everything the CLI did, as buttons and forms. */
export default function AdminEvent() {
  const { eventId } = useLocalSearchParams<{ eventId: string }>();
  const { theme } = useTheme();
  const router = useRouter();
  const { account, adminFetch } = useAdmin();
  const active = !!account && !account.must_change_password;
  const [summary, setSummary] = useState<AdminEventSummary | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [tab, setTab] = useState<Tab>('overview');

  const reload = useCallback(async () => {
    try {
      setSummary(await adminFetch<AdminEventSummary>(`/v1/admin/events/${eventId}`));
      setError(null);
    } catch (e) {
      setError(adminError(e));
    }
  }, [adminFetch, eventId]);

  useEffect(() => {
    if (active) void reload();
  }, [active, reload]);

  // Counts stay current while the overview is open (registrations and check-ins come in live).
  useEffect(() => {
    if (!active || tab !== 'overview') return;
    const id = setInterval(() => void reload(), 15_000);
    return () => clearInterval(id);
  }, [active, tab, reload]);

  const ev = summary?.event;
  const days = summary?.days.map((d) => d.day) ?? [];

  return (
    <AdminFrame title={ev?.name ?? 'Event'} onBack={() => (router.canGoBack() ? router.back() : router.replace('/admin'))}>
      {ev ? (
        <Hero>
          <HeroText variant="overline">ADMIN</HeroText>
          <HeroText variant="title">{ev.name}</HeroText>
          <HeroText>{[days.length ? formatDayRange(days, 'en') : null, ev.location_text, ev.slug].filter(Boolean).join(' · ')}</HeroText>
        </Hero>
      ) : null}
      {ev ? (
        <View style={{ flexDirection: 'row', gap: theme.space(1), flexWrap: 'wrap', alignItems: 'center' }}>
          <Badge tone={ev.registration_open ? 'ok' : 'warning'}>{ev.registration_open ? 'Registration open' : 'Registration closed'}</Badge>
          <Badge tone={ev.qr_released_at ? 'ok' : 'neutral'}>{ev.qr_released_at ? 'QR tickets released' : 'QR tickets not released'}</Badge>
        </View>
      ) : null}
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {error && !summary ? <Button label="Try again" variant="secondary" onPress={() => void reload()} /> : null}
      {!summary && !error ? <Loading label="Loading event…" /> : null}
      {summary ? (
        <>
          <Tabs value={tab} options={TABS} onChange={setTab} />
          {tab === 'overview' ? <OverviewTab summary={summary} reload={reload} /> : null}
          {tab === 'guests' ? <GuestsTab summary={summary} /> : null}
          {tab === 'import' ? <ImportTab summary={summary} reload={reload} /> : null}
          {tab === 'export' ? <ExportTab summary={summary} /> : null}
          {tab === 'team' ? <TeamTab summary={summary} reload={reload} /> : null}
        </>
      ) : null}
    </AdminFrame>
  );
}
