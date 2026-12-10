import { useCallback, useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';
import { useRouter } from 'expo-router';
import { ADMIN_SESSION_IDLE_MINUTES } from '@event-pass/schema/constants';
import { Badge, Button, Card, EmptyState, Loading, Notice, Screen, Text, TextField } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { AdminFrame } from '@/features/admin/AdminFrame';
import { adminError, useAdmin } from '@/features/admin/AdminProvider';
import type { AdminEventListItem } from '@/features/admin/types';
import { formatDayRange } from '@/lib/format';
import { useTheme } from '@/theme/ThemeProvider';

/** /admin: sign in with email + password, then the event list. */
export default function AdminHome() {
  const { ready, account } = useAdmin();
  if (!ready) return <Screen wide showSettings={false} showHome={false}><Loading label="Loading…" /></Screen>;
  return account ? <EventList /> : <SignIn />;
}

function SignIn() {
  const { theme } = useTheme();
  const { signIn, notice } = useAdmin();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const canSubmit = email.trim().length > 3 && password.length > 0;

  const submit = async () => {
    if (!canSubmit) return;
    setBusy(true);
    setError(null);
    try {
      await signIn(email, password);
      setPassword('');
    } catch (e) {
      setError(adminError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Screen showSettings={false} showHome={false}>
      <Card style={{ gap: theme.space(2), marginTop: theme.space(4) }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(1) }}>
          <Icon name="key" size={24} color={theme.colors.primary} />
          <Text variant="title" role="heading">Admin sign-in</Text>
        </View>
        <Text variant="muted">For the event organisers only.</Text>
        {notice ? <Notice tone="warning">{notice}</Notice> : null}
        <TextField label="Email" value={email} onChangeText={setEmail} keyboardType="email-address" autoCapitalize="none"
          autoCorrect={false} autoComplete="username" textContentType="username" />
        <TextField
          label="Password"
          value={password}
          onChangeText={(v) => {
            setPassword(v);
            if (error) setError(null);
          }}
          secureTextEntry
          autoComplete="current-password"
          textContentType="password"
          onSubmitEditing={() => void submit()}
          error={error}
        />
        <Button label="Sign in" icon="key" onPress={() => void submit()} busy={busy} disabled={!canSubmit} />
        <Text variant="muted">
          {`You are signed out after ${ADMIN_SESSION_IDLE_MINUTES} minutes without activity and when you close this tab. ` +
            'Forgot the password? The technical team can set a new temporary one.'}
        </Text>
      </Card>
    </Screen>
  );
}

function EventList() {
  const { theme } = useTheme();
  const router = useRouter();
  const { adminFetch, account } = useAdmin();
  // Load only once the first password is changed; AdminFrame shows that form until then.
  const active = !!account && !account.must_change_password;
  const [events, setEvents] = useState<AdminEventListItem[] | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!active) return;
    setError(null);
    try {
      setEvents((await adminFetch<{ items: AdminEventListItem[] }>('/v1/admin/events')).items);
    } catch (e) {
      setError(adminError(e));
    }
  }, [adminFetch, active]);

  useEffect(() => {
    void load();
  }, [load]);

  return (
    <AdminFrame>
      <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', flexWrap: 'wrap', gap: theme.space(1) }}>
        <Text variant="title" role="heading">Events</Text>
        <Button label="Create event" icon="plus" onPress={() => router.push('/admin/new')} />
      </View>
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {error ? <Button label="Try again" variant="secondary" onPress={() => void load()} /> : null}
      {!events && !error ? <Loading label="Loading events…" /> : null}
      {events && events.length === 0 ? (
        <EmptyState icon="calendar" title="No events yet" body="Create the first event with “Create event”." />
      ) : null}
      {events?.map((e) => (
        <Pressable
          key={e.id}
          role="link"
          accessibilityLabel={`Open ${e.name}`}
          onPress={() => router.push({ pathname: '/admin/[eventId]', params: { eventId: e.id } })}
        >
          <Card>
            <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(2) }}>
              <View style={{ flex: 1, gap: 4 }}>
                <Text variant="title">{e.name}</Text>
                <Text variant="muted">
                  {[e.first_day && e.last_day ? formatDayRange([e.first_day, e.last_day], 'en') : 'No days yet', e.location_text, e.slug]
                    .filter(Boolean)
                    .join(' · ')}
                </Text>
                <View style={{ flexDirection: 'row', gap: theme.space(1), flexWrap: 'wrap', marginTop: 4 }}>
                  <Badge tone={e.registration_open ? 'ok' : 'warning'}>{e.registration_open ? 'Registration open' : 'Registration closed'}</Badge>
                  <Badge tone={e.qr_released_at ? 'ok' : 'neutral'}>{e.qr_released_at ? 'QR tickets released' : 'QR tickets not released'}</Badge>
                </View>
              </View>
              <Icon name="chevron" size={22} color={theme.colors.muted} />
            </View>
          </Card>
        </Pressable>
      ))}
    </AdminFrame>
  );
}
