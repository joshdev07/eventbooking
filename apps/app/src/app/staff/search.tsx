import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { ApiRequestError } from '@/api/client';
import { Badge, Button, Card, EmptyState, Loading, Notice, Screen, Text, TextField } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { useI18n } from '@/i18n/I18nProvider';
import { ScanResultView } from '@/features/staff/ScanResultView';
import { useStaff } from '@/features/staff/StaffProvider';
import type { GuestHit, GuestPage, ScanResponse } from '@/features/staff/types';
import { UndoCheckin } from '@/features/staff/UndoLast';
import { useTheme } from '@/theme/ThemeProvider';

/** Guests per page; the API caps it at 50. */
const PAGE_SIZE = 25;

function initials(name: string): string {
  return name.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]!.toUpperCase()).join('') || '?';
}

/** Manual fallback (briefing 3.2): find by name or company, tap "admit" (recorded as method = manual). */
export default function SearchScreen() {
  const { t } = useI18n();
  const { theme } = useTheme();
  const router = useRouter();
  const { session, dayId, staffFetch, setLastCheckin } = useStaff();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<GuestHit[] | null>(null);
  const [nextCursor, setNextCursor] = useState<string | null>(null);
  const [loadingMore, setLoadingMore] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResponse | null>(null);
  const [admitting, setAdmitting] = useState<string | null>(null);
  const seq = useRef(0);

  const pagePath = useCallback(
    (term: string, cursor?: string) => {
      const p = new URLSearchParams({ event_day_id: dayId ?? '', limit: String(PAGE_SIZE) });
      if (term) p.set('q', term);
      if (cursor) p.set('cursor', cursor);
      return `/v1/staff/guests?${p.toString()}`;
    },
    [dayId],
  );

  /** First page: all guests A-Z when the field is empty, otherwise the matches (2+ characters). */
  const search = useCallback(
    async (raw: string) => {
      const term = raw.trim();
      if (!dayId || term.length === 1) return;
      const mine = ++seq.current;
      try {
        const r = await staffFetch<GuestPage>(pagePath(term));
        if (mine === seq.current) {
          setHits(r.items);
          setNextCursor(r.next_cursor);
          setError(null);
        }
      } catch (e) {
        if (mine === seq.current) setError(e instanceof ApiRequestError && e.code === 'network_error' ? t('error.network') : t('form.errorGeneric'));
      }
    },
    [dayId, staffFetch, pagePath, t],
  );

  /** Next page (keyset cursor from the API), appended below. */
  const loadMore = async () => {
    if (!nextCursor || loadingMore) return;
    const mine = seq.current;
    setLoadingMore(true);
    try {
      const r = await staffFetch<GuestPage>(pagePath(q.trim(), nextCursor));
      if (mine === seq.current) {
        setHits((prev) => {
          const seen = new Set((prev ?? []).map((h) => h.registration_id));
          return [...(prev ?? []), ...r.items.filter((h) => !seen.has(h.registration_id))];
        });
        setNextCursor(r.next_cursor);
      }
    } catch (e) {
      if (mine === seq.current) setError(e instanceof ApiRequestError && e.code === 'network_error' ? t('error.network') : t('form.errorGeneric'));
    } finally {
      setLoadingMore(false);
    }
  };

  /** After admit/undo: update just that row instead of reloading every page. */
  const refreshRow = (registrationId: string, patch: Partial<GuestHit>) =>
    setHits((prev) => prev?.map((h) => (h.registration_id === registrationId ? { ...h, ...patch } : h)) ?? prev);

  // Search while typing, with a short pause so every keystroke does not hit the API.
  useEffect(() => {
    const id = setTimeout(() => void search(q), 300);
    return () => clearTimeout(id);
  }, [q, search]);

  const admit = async (hit: GuestHit) => {
    setAdmitting(hit.registration_id);
    try {
      const r = await staffFetch<ScanResponse>('/v1/staff/checkins', {
        method: 'POST',
        body: { registration_id: hit.registration_id, method: 'manual', event_day_id: dayId },
      });
      if (r.result === 'ok' && r.checkin_id) {
        setLastCheckin({ checkin_id: r.checkin_id, name: r.guest?.name ?? hit.name });
        refreshRow(hit.registration_id, { status: 'checked_in', checkin_id: r.checkin_id, checked_in_at: new Date().toISOString() });
      } else if (r.result === 'already_checked_in') {
        refreshRow(hit.registration_id, { status: 'checked_in' });
      } else if (r.result === 'cancelled') {
        refreshRow(hit.registration_id, { status: 'cancelled' });
      }
      setResult(r);
      setTimeout(() => setResult(null), 2000);
    } catch (e) {
      setError(e instanceof ApiRequestError && e.code === 'network_error' ? t('error.network') : t('form.errorGeneric'));
    } finally {
      setAdmitting(null);
    }
  };

  if (!session || !dayId) return <Redirect href="/staff" />;

  return (
    <View style={{ flex: 1 }}>
      <Screen showSettings={false} title={t('search.heading')} onBack={() => (router.canGoBack() ? router.back() : router.replace('/staff'))}>
        <TextField
          label={t('search.label')}
          hint={t('search.hint')}
          value={q}
          onChangeText={setQ}
          autoCorrect={false}
          autoComplete="off"
          returnKeyType="search"
          onSubmitEditing={() => void search(q)}
          autoFocus
        />
        {error ? <Notice tone="danger">{error}</Notice> : null}
        {!hits && !error ? <Loading label={t('invite.loading')} /> : null}
        {hits && hits.length > 0 && !q.trim() ? <Text variant="muted">{t('search.all')}</Text> : null}
        {hits && hits.length === 0 ? <EmptyState icon="search" title={q.trim() ? t('search.none') : t('search.empty')} /> : null}
        {hits?.map((h) => (
          <Card key={h.registration_id}>
            <View style={{ flexDirection: 'row', alignItems: 'flex-start', gap: theme.space(1.5) }}>
              <View style={{ width: 44, height: 44, borderRadius: 22, backgroundColor: theme.colors.primarySoft, alignItems: 'center', justifyContent: 'center' }}>
                <Text variant="label" style={{ color: theme.colors.primary }}>{initials(h.name)}</Text>
              </View>
              <View style={{ flex: 1, gap: 2 }}>
                <Text variant="title">{h.name}</Text>
                {h.company ? <Text variant="muted">{h.company}</Text> : null}
                <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(1), marginTop: 4, flexWrap: 'wrap' }}>
                  <Badge tone={h.status === 'checked_in' ? 'ok' : h.status === 'cancelled' ? 'danger' : 'primary'}>{t(`search.status.${h.status}`)}</Badge>
                  <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                    <Icon name="users" size={16} color={theme.colors.muted} />
                    <Text variant="muted">{h.party_size}</Text>
                  </View>
                </View>
              </View>
            </View>
            {h.status === 'registered' ? (
              <Button label={t('search.admit')} icon="check" onPress={() => void admit(h)} busy={admitting === h.registration_id} />
            ) : null}
            {h.status === 'checked_in' && h.checkin_id ? (
              <UndoCheckin
                checkinId={h.checkin_id}
                name={h.name}
                label={t('scan.undo')}
                onDone={() => refreshRow(h.registration_id, { status: 'registered', checkin_id: null, checked_in_at: null })}
              />
            ) : null}
          </Card>
        ))}
        {nextCursor ? (
          <Button label={t('search.more')} icon="users" variant="ghost" busy={loadingMore} onPress={() => void loadMore()} />
        ) : null}
      </Screen>
      {result ? <ScanResultView result={result} timeZone={session.event.timezone} onDismiss={() => setResult(null)} /> : null}
    </View>
  );
}
