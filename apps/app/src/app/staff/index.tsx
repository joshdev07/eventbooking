import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useFocusEffect, useRouter } from 'expo-router';
import { ApiRequestError, apiFetch, EVENT_SLUG } from '@/api/client';
import {
  ActionRow,
  Button,
  Card,
  Choice,
  DateTiles,
  EmptyState,
  Hero,
  HeroText,
  Loading,
  Notice,
  Screen,
  StatTile,
  Text,
  TextField,
} from '@/components/ui';
import { useI18n } from '@/i18n/I18nProvider';
import { dayParts, formatDay, formatDayLabel, formatDayRange } from '@/lib/format';
import { getPref, setPref } from '@/lib/prefs';
import { canShareCsv, CSV_FOLDER_CHOICE, saveCsv, type CsvMode } from '@/lib/saveCsv';
import { localToday, useStaff, type StaffSession } from '@/features/staff/StaffProvider';
import type { Overview, StaffEventOption } from '@/features/staff/types';
import { UndoLast } from '@/features/staff/UndoLast';
import { useTheme } from '@/theme/ThemeProvider';
import { useToast } from '@/components/Toast';
import { notifyDone } from '@/lib/notify';

/** Team area (/staff, "Team" in the app): PIN login, then the door overview. */
export default function StaffHome() {
  const { ready, session } = useStaff();
  const { t } = useI18n();
  if (!ready) return <Screen><Loading label={t('invite.loading')} /></Screen>;
  return session ? <Dashboard /> : <PinLogin />;
}

const LAST_EVENT_KEY = 'staff_last_event';

function PinLogin() {
  const { t, locale } = useI18n();
  const { theme } = useTheme();
  const router = useRouter();
  const { login, expired } = useStaff();
  const [pin, setPin] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  // Event picker: every event with team access whose days are not over yet.
  const [events, setEvents] = useState<StaffEventOption[] | null>(null);
  const [eventsError, setEventsError] = useState<string | null>(null);
  const [slug, setSlug] = useState<string | null>(null);

  const loadEvents = useCallback(async () => {
    setEventsError(null);
    try {
      const [r, last] = await Promise.all([
        apiFetch<{ items: StaffEventOption[] }>('/v1/staff/events'),
        getPref(LAST_EVENT_KEY).catch(() => null),
      ]);
      setEvents(r.items);
      const pick = r.items.find((e) => e.slug === last) ?? r.items.find((e) => e.slug === EVENT_SLUG) ?? r.items[0];
      setSlug(pick?.slug ?? null);
    } catch (e) {
      setEventsError(e instanceof ApiRequestError && e.code === 'network_error' ? t('error.network') : t('form.errorGeneric'));
    }
  }, [t]);

  useEffect(() => {
    void loadEvents();
  }, [loadEvents]);

  const submit = async () => {
    if (!slug) return;
    if (!/^\d{6,8}$/.test(pin)) {
      setError(t('staff.pinWrong'));
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const s = await apiFetch<StaffSession>('/v1/staff/login', { method: 'POST', body: { event_slug: slug, pin } });
      setPin('');
      void setPref(LAST_EVENT_KEY, slug).catch(() => undefined);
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
    <Screen
      title={t('staff.heading')}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
      footer={<Button label={t('staff.login')} icon="key" onPress={submit} busy={busy} disabled={!slug} style={{ flex: 1 }} />}
    >
      {expired ? <Notice tone="warning">{t('staff.sessionExpired')}</Notice> : null}
      {eventsError ? (
        <Notice tone="danger" icon="wifiOff">{eventsError}</Notice>
      ) : null}
      {eventsError ? <Button label={t('error.retry')} variant="ghost" onPress={() => void loadEvents()} /> : null}
      {!events && !eventsError ? <Loading label={t('invite.loading')} /> : null}
      {events && events.length === 0 ? <Notice tone="warning" icon="calendar">{t('staff.eventNone')}</Notice> : null}
      {events && events.length > 0 ? (
        <Choice
          label={t('staff.event')}
          value={slug}
          onChange={(v) => {
            setSlug(v);
            if (error) setError(null);
          }}
          options={events.map((e) => ({
            value: e.slug,
            label: e.name,
            detail: [
              e.first_day === e.last_day
                ? formatDay(e.first_day, locale)
                : formatDayRange([e.first_day, e.last_day], locale),
              e.location_text,
            ].filter(Boolean).join(' · '),
          }))}
        />
      ) : null}
      <Card style={{ alignItems: 'center', paddingVertical: theme.space(3) }}>
        <EmptyState icon="users" title={t('staff.heading')} body={t('staff.pinHint')} />
        <View style={{ alignSelf: 'stretch' }}>
          <TextField
            label={t('staff.pinLabel')}
            large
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
        </View>
      </Card>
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
  const [csvBusy, setCsvBusy] = useState<CsvMode | null>(null);
  const [savedToFolder, setSavedToFolder] = useState(false);
  const { toast, show: showToast } = useToast(4000);
  const [shareable] = useState(canShareCsv);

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
  const selected = session.days.find((d) => d.event_day_id === dayId);

  const dayList = async (mode: CsvMode, pickFolder = false) => {
    if (!dayId) return;
    setCsvBusy(mode);
    setNotice(null);
    try {
      const csv = await staffFetch<string>(
        // English UI -> comma (Excel set to English shows `;` files in one column); German -> `;`.
        `/v1/staff/export/day.csv?event_day_id=${dayId}&sep=${locale === 'en' ? 'comma' : 'semicolon'}`,
        { text: true },
      );
      const filename = `day-${selected?.day ?? 'day'}.csv`;
      const res = await saveCsv(filename, csv, mode, { pickFolder });
      if (res.status === 'saved') {
        const msg = res.folder ? t('staff.dayListSavedIn', { folder: res.folder }) : t('staff.dayListDone');
        setNotice(msg);
        showToast(msg);
        void notifyDone(t('staff.dayListNotifyTitle'), res.folder ? `${filename} · ${res.folder}` : filename);
        setSavedToFolder(CSV_FOLDER_CHOICE);
      }
    } catch (e) {
      const msg = e instanceof ApiRequestError && e.code === 'network_error' ? t('error.network') : t('form.errorGeneric');
      setNotice(msg);
      showToast(msg, 'danger');
    } finally {
      setCsvBusy(null);
    }
  };

  const pct = ov && ov.capacity > 0 ? Math.min(100, Math.round((ov.checked_in_headcount / ov.capacity) * 100)) : 0;

  return (
    <Screen>
      <Hero>
        <HeroText variant="overline">{t('staff.heading').toUpperCase()}</HeroText>
        <HeroText variant="title">{session.event.name}</HeroText>
        {selected ? <HeroText>{formatDay(selected.day, locale)}{selected.day === today ? ` · ${t('staff.today')}` : ''}</HeroText> : null}
      </Hero>

      {session.days.length > 1 ? (
        <DateTiles
          label={t('staff.day')}
          value={dayId}
          onChange={setDayId}
          options={session.days.map((d) => ({
            value: d.event_day_id,
            ...dayParts(d.day, locale),
            status: d.day === today ? t('staff.today') : d.label ? formatDayLabel(d.label, locale) : '',
            tone: 'ok',
            a11yLabel: `${d.label ? `${formatDayLabel(d.label, locale)}, ` : ''}${formatDay(d.day, locale)}${d.day === today ? `, ${t('staff.today')}` : ''}`,
          }))}
        />
      ) : null}

      {ov ? (
        <View style={{ gap: theme.space(1.5) }} accessibilityLiveRegion="polite">
          <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: theme.space(1.5) }}>
            <StatTile tone="primary" label={t('staff.checkedIn').toUpperCase()} value={String(ov.checked_in_headcount)} sub={`/ ${ov.capacity} · ${pct}%`} />
            <StatTile label={t('staff.registered').toUpperCase()} value={String(ov.registered_headcount)} />
            <StatTile label={t('staff.free').toUpperCase()} value={String(ov.free_places)} />
          </View>
          <View style={{ height: 8, borderRadius: 4, backgroundColor: theme.colors.primarySoft, overflow: 'hidden' }}>
            <View style={{ width: `${pct}%`, height: 8, backgroundColor: theme.colors.primary }} />
          </View>
          <Text variant="muted">
            {ov.last_checkin_at ? `${t('staff.lastCheckin', { time: time(ov.last_checkin_at) })} · ` : ''}
            {t('staff.refreshing')}
          </Text>
        </View>
      ) : (
        <Loading label={t('invite.loading')} />
      )}
      {offline ? <Notice tone="danger" icon="wifiOff">{t('error.network')}</Notice> : null}

      <ActionRow icon="scan" label={t('staff.scan')} tone="primary" onPress={() => router.push('/staff/scan')} />
      <ActionRow icon="search" label={t('staff.search')} onPress={() => router.push('/staff/search')} />
      <UndoLast onDone={() => void refresh()} />
      <ActionRow icon="download" label={t('staff.dayList')} onPress={() => void dayList('save')} busy={csvBusy === 'save'} />
      {shareable ? <ActionRow icon="share" label={t('staff.dayListShare')} onPress={() => void dayList('share')} busy={csvBusy === 'share'} /> : null}
      {notice ? <Notice tone="ok">{notice}</Notice> : null}
      {notice && savedToFolder ? (
        <Button label={t('staff.dayListFolder')} icon="download" variant="ghost" onPress={() => void dayList('save', true)} />
      ) : null}
      <Button label={t('staff.logout')} icon="logout" variant="ghost" onPress={() => void logout()} />
      {toast}
    </Screen>
  );
}
