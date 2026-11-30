import { useCallback, useEffect, useRef, useState } from 'react';
import { View } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { ApiRequestError } from '@/api/client';
import { Button, Card, ErrorText, LinkButton, Row, Screen, Text, TextField } from '@/components/ui';
import { useI18n } from '@/i18n/I18nProvider';
import { ScanResultView } from '@/features/staff/ScanResultView';
import { useStaff } from '@/features/staff/StaffProvider';
import type { GuestHit, ScanResponse } from '@/features/staff/types';
import { UndoCheckin } from '@/features/staff/UndoLast';
import { useTheme } from '@/theme/ThemeProvider';

/** Manual fallback (briefing 3.2): find by name or company, tap "admit" (recorded as method = manual). */
export default function SearchScreen() {
  const { t } = useI18n();
  const { theme } = useTheme();
  const router = useRouter();
  const { session, dayId, staffFetch, setLastCheckin } = useStaff();
  const [q, setQ] = useState('');
  const [hits, setHits] = useState<GuestHit[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [result, setResult] = useState<ScanResponse | null>(null);
  const [admitting, setAdmitting] = useState<string | null>(null);
  const seq = useRef(0);

  const search = useCallback(
    async (term: string) => {
      if (!dayId || term.trim().length < 2) {
        setHits(null);
        return;
      }
      const mine = ++seq.current;
      try {
        const r = await staffFetch<{ items: GuestHit[] }>(
          `/v1/staff/guests?event_day_id=${dayId}&q=${encodeURIComponent(term.trim())}`,
        );
        if (mine === seq.current) {
          setHits(r.items);
          setError(null);
        }
      } catch (e) {
        if (mine === seq.current) setError(e instanceof ApiRequestError && e.code === 'network_error' ? t('error.network') : t('form.errorGeneric'));
      }
    },
    [dayId, staffFetch, t],
  );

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
      if (r.result === 'ok' && r.checkin_id) setLastCheckin({ checkin_id: r.checkin_id, name: r.guest?.name ?? hit.name });
      setResult(r);
      setTimeout(() => setResult(null), 2000);
      void search(q);
    } catch (e) {
      setError(e instanceof ApiRequestError && e.code === 'network_error' ? t('error.network') : t('form.errorGeneric'));
    } finally {
      setAdmitting(null);
    }
  };

  if (!session || !dayId) return <Redirect href="/staff" />;

  return (
    <View style={{ flex: 1 }}>
      <Screen showSettings={false}>
        <LinkButton label={`← ${t('staff.back')}`} onPress={() => (router.canGoBack() ? router.back() : router.replace('/staff'))} />
        <Text variant="heading">{t('search.heading')}</Text>
        <TextField
          label={t('search.label')}
          hint={t('search.hint')}
          value={q}
          onChangeText={setQ}
          autoCorrect={false}
          autoComplete="off"
          returnKeyType="search"
          onSubmitEditing={() => void search(q)}
        />
        {error ? <ErrorText>{error}</ErrorText> : null}
        {hits && hits.length === 0 ? <Text variant="muted">{t('search.none')}</Text> : null}
        {hits?.map((h) => (
          <Card key={h.registration_id}>
            <Text variant="label">{h.name}</Text>
            {h.company ? <Text variant="muted">{h.company}</Text> : null}
            <Row label={t('confirm.party')} value={String(h.party_size)} />
            <Row label={t('confirm.status')} value={t(`search.status.${h.status}`)} />
            <View style={{ gap: theme.space(1) }}>
              {h.status === 'registered' ? (
                <Button label={t('search.admit')} onPress={() => void admit(h)} busy={admitting === h.registration_id} />
              ) : null}
              {h.status === 'checked_in' && h.checkin_id ? (
                <UndoCheckin checkinId={h.checkin_id} name={h.name} label={t('scan.undo')} onDone={() => void search(q)} />
              ) : null}
            </View>
          </Card>
        ))}
      </Screen>
      {result ? <ScanResultView result={result} timeZone={session.event.timezone} onDismiss={() => setResult(null)} /> : null}
    </View>
  );
}
