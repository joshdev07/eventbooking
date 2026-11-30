import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { ApiRequestError, apiFetch, EVENT_SLUG } from '@/api/client';
import { Button, Card, Choice, ErrorText, Loading, Row, Screen, Text, TextField } from '@/components/ui';
import { useI18n } from '@/i18n/I18nProvider';
import { formatDay } from '@/lib/format';
import { saveCsv } from '@/lib/saveCsv';
import { localToday, useStaff, type StaffSession } from '@/features/staff/StaffProvider';
import type { Overview } from '@/features/staff/types';
import { UndoLast } from '@/features/staff/UndoLast';
import { useTheme } from '@/theme/ThemeProvider';

/** Team area (/staff, "Team" in the app): PIN login, then the door overview. */
export default function StaffHome() {
  const { ready, session } = useStaff();
  const { t } = useI18n();
  if (!ready) return <Screen><Loading label={t('invite.loading')} /></Screen>;
  return session ? <Dashboard /> : <PinLogin />;
}

function PinLogin() {
  const { t } = useI18n();
  const { login, expired } = useStaff();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const submit = async () => {
    if (!/^\d{6,8}$/.test(pin)) {
      setError(t('staff.pinWrong'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const s = await apiFetch<StaffSession>('/v1/staff/login', { method: 'POST', body: { event_slug: EVENT_SLUG, pin } });
      setPin('');
      login(s);
    } catch (e) {
      if (e instanceof ApiRequestError && e.code === 'pin_locked') setError(t('staff.pinLocked', { minutes: 15 }));
      else if (e instanceof ApiRequestError && e.code === 'network_error') setError(t('error.network'));
      else if (e instanceof ApiRequestError && e.status === 429) setError(t('code.tooMany'));
      else setError(t('staff.pinWrong'));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen>
      <Text variant="heading">{t('staff.heading')}</Text>
      {expired ? <Text role="alert">{t('staff.sessionExpired')}</Text> : null}
      <TextField
        label={t('staff.pinLabel')}
        hint={t('staff.pinHint')}
        value={pin}
        onChangeText={(v) => {
          setPin(v.replace(/\D/g, '').slice(0, 8));
          if (error) setError(null);
        }}
        keyboardType="number-pad"
        secureTextEntry
        autoComplete="off"
        textContentType="oneTimeCode"
        onSubmitEditing={submit}
        returnKeyType="go"
        error={error}
      />
      <Button label={t('staff.login')} onPress={submit} busy={busy} />
    </Screen>
  );
}

function Dashboard() {
  const { t, locale } = useI18n();
  const { theme } = useTheme();
  const router = useRouter();
  const { session, dayId, setDayId, staffFetch, logout } = useStaff();
  const [ov, setOv] = useState<Overview | null>(null);
  const [offline, setOffline] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);
  const [csvBusy, setCsvBusy] = useState(false);

  const refresh = useCallback(async () => {
    if (!dayId) return;
    try {
      setOv(await staffFetch<Overview>(`/v1/staff/overview?event_day_id=${dayId}`));
      setOffline(false);
    } catch (e) {
      if (e instanceof ApiRequestError && e.code === 'network_error') setOffline(true);
    }
  }, [dayId, staffFetch]);

  // Live overview: poll every 5 s while this screen is visible (briefing 3.2: polling is fine).
  useFocusEffect(
    useCallback(() => {
      void refresh();
      const id = setInterval(() => void refresh(), 5000);
      return () => clearInterval(id);
    }, [refresh]),
  );
  useEffect(() => setOv(null), [dayId]);

  if (!session) return null;
  const today = localToday(session.event.timezone);
  const time = (iso: string) =>
    new Intl.DateTimeFormat(locale === 'de' ? 'de-DE' : 'en-GB', { timeZone: session.event.timezone, hour: '2-digit', minute: '2-digit' }).format(new Date(iso));

  const downloadDayList = async () => {
    if (!dayId) return;
    setCsvBusy(true);
    setNotice(null);
    try {
      const csv = await staffFetch<string>(`/v1/staff/export/day.csv?event_day_id=${dayId}`, { text: true });
      const day = session.days.find((d) => d.event_day_id === dayId)?.day ?? 'day';
      await saveCsv(`day-${day}.csv`, csv);
      setNotice(t('staff.dayListDone'));
    } catch (e) {
      setNotice(e instanceof ApiRequestError && e.code === 'network_error' ? t('error.network') : t('form.errorGeneric'));
    } finally {
      setCsvBusy(false);
    }
  };

  return (
    <Screen>
      <Text variant="heading">{t('staff.heading')}</Text>
      <Text variant="muted">{session.event.name}</Text>

      <Choice
        label={t('staff.day')}
        value={dayId}
        onChange={setDayId}
        options={session.days.map((d) => ({
          value: d.event_day_id,
          label: `${d.label ? `${d.label} · ` : ''}${formatDay(d.day, locale)}`,
          detail: d.day === today ? t('staff.today') : undefined,
        }))}
      />

      <Card>
        {ov ? (
          <View style={{ gap: theme.space(1) }} accessibilityLiveRegion="polite">
            <Row label={t('staff.checkedIn')} value={`${ov.checked_in_headcount} / ${ov.capacity}`} />
            <Row label={t('staff.registered')} value={String(ov.registered_headcount)} />
            <Row label={t('staff.free')} value={String(ov.free_places)} />
            {ov.last_checkin_at ? <Text variant="muted">{t('staff.lastCheckin', { time: time(ov.last_checkin_at) })}</Text> : null}
            <Text variant="muted">{t('staff.refreshing')}</Text>
          </View>
        ) : (
          <Loading label={t('invite.loading')} />
        )}
        {offline ? <ErrorText>{t('error.network')}</ErrorText> : null}
      </Card>

      <Button label={t('staff.scan')} onPress={() => router.push('/staff/scan')} disabled={!dayId} />
      <Button label={t('staff.search')} variant="secondary" onPress={() => router.push('/staff/search')} disabled={!dayId} />
      <UndoLast onDone={() => void refresh()} />
      <Button label={t('staff.dayList')} variant="secondary" onPress={downloadDayList} busy={csvBusy} />
      {notice ? <Text accessibilityLiveRegion="polite">{notice}</Text> : null}
      <Button label={t('staff.logout')} variant="secondary" onPress={() => void logout()} />
    </Screen>
  );
}
