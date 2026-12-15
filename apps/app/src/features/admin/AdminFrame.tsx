import { useState, type ReactNode } from 'react';
import { Pressable, useWindowDimensions, View } from 'react-native';
import { Redirect, usePathname, useRouter } from 'expo-router';
import { ADMIN_PASSWORD_MIN_LENGTH, ADMIN_SESSION_IDLE_MINUTES } from '@event-pass/schema/constants';
import { Button, Card, Divider, Loading, Notice, Screen, Text, TextField } from '@/components/ui';
import { Icon, type IconName } from '@/components/Icon';
import { useTheme } from '@/theme/ThemeProvider';
import { adminError, useAdmin } from './AdminProvider';

/**
 * Every signed-in admin page: menu (Events, New event, Settings, Sign out), sign-in guard, and the
 * forced change of the first password before anything else can be used.
 */
export function AdminFrame({ title, onBack, children }: { title?: string; onBack?: () => void; children: ReactNode }) {
  const { ready, account } = useAdmin();
  if (!ready) return <Screen wide showSettings={false} showHome={false}><Loading label="Loading…" /></Screen>;
  if (!account) return <Redirect href="/admin" />;
  if (account.must_change_password) {
    return (
      <Screen showSettings={false} showHome={false}>
        <ChangePasswordForm first />
      </Screen>
    );
  }
  return (
    <Screen wide showSettings={false} showHome={false} title={title} onBack={onBack}>
      <AdminMenu />
      {children}
    </Screen>
  );
}

/** Below this width the menu folds into a "Menu" button (phones, small tablets). */
const NARROW_MENU = 768;

type Page = { label: string; href: '/admin' | '/admin/new' | '/admin/settings'; icon: 'calendar' | 'plus' | 'settings' };
const PAGES: Page[] = [
  { label: 'Events', href: '/admin', icon: 'calendar' },
  { label: 'New event', href: '/admin/new', icon: 'plus' },
  { label: 'Settings', href: '/admin/settings', icon: 'settings' },
];

function AdminMenu() {
  const { theme } = useTheme();
  const router = useRouter();
  const path = usePathname();
  const { width } = useWindowDimensions();
  const { account, signOut } = useAdmin();
  const [open, setOpen] = useState(false);
  const email = (
    <Text variant="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
      {account?.email}
    </Text>
  );

  if (width < NARROW_MENU) {
    const row = (key: string, label: string, icon: IconName, onPress: () => void, current = false) => (
      <Pressable
        key={key}
        role="menuitem"
        accessibilityLabel={label}
        onPress={() => {
          setOpen(false);
          onPress();
        }}
        style={{
          minHeight: 48,
          flexDirection: 'row',
          alignItems: 'center',
          gap: theme.space(1.5),
          paddingHorizontal: theme.space(1.5),
          borderRadius: theme.radius.sm,
          backgroundColor: current ? theme.colors.primarySoft : 'transparent',
        }}
      >
        <Icon name={icon} size={20} color={current ? theme.colors.primary : theme.colors.text} />
        <Text variant="label" style={{ color: current ? theme.colors.primary : theme.colors.text }}>{label}</Text>
      </Pressable>
    );
    return (
      <View role="navigation" style={{ gap: theme.space(1) }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', gap: theme.space(1) }}>
          {email}
          <Button
            label={open ? 'Close' : 'Menu'}
            icon={open ? 'x' : 'menu'}
            variant="secondary"
            onPress={() => setOpen((o) => !o)}
            style={{ minHeight: 44 }}
          />
        </View>
        {open ? (
          <Card padded={false} style={{ padding: theme.space(1), gap: theme.space(0.5) }}>
            {PAGES.map((p) => row(p.href, p.label, p.icon, () => router.push(p.href), path === p.href))}
            <Divider />
            {row('signout', 'Sign out', 'logout', () => void signOut())}
          </Card>
        ) : null}
      </View>
    );
  }

  return (
    <View role="navigation" style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(0.5) }}>
      {PAGES.map((p) => (
        <Button
          key={p.href}
          label={p.label}
          icon={p.icon}
          variant={path === p.href ? 'secondary' : 'ghost'}
          onPress={() => router.push(p.href)}
          style={{ minHeight: 44 }}
        />
      ))}
      <View style={{ flex: 1 }} />
      {email}
      <Button label="Sign out" icon="logout" variant="ghost" onPress={() => void signOut()} style={{ minHeight: 44 }} />
    </View>
  );
}

/** Change the own password. `first`: shown right after the first sign-in, cannot be skipped. */
export function ChangePasswordForm({ first = false }: { first?: boolean }) {
  const { theme } = useTheme();
  const { adminFetch, passwordChanged, signOut } = useAdmin();
  const [current, setCurrent] = useState('');
  const [next, setNext] = useState('');
  const [repeat, setRepeat] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);

  const tooShort = next.length > 0 && next.length < ADMIN_PASSWORD_MIN_LENGTH;
  const mismatch = repeat.length > 0 && repeat !== next;
  const canSave = current.length > 0 && next.length >= ADMIN_PASSWORD_MIN_LENGTH && repeat === next;

  const save = async () => {
    if (!canSave) return;
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      const r = await adminFetch<{ other_sessions_ended: number }>('/v1/admin/auth/password', {
        method: 'POST',
        body: { current_password: current, new_password: next },
      });
      setCurrent('');
      setNext('');
      setRepeat('');
      setDone(r.other_sessions_ended > 0
        ? `Password changed. ${r.other_sessions_ended} other device(s) were signed out.`
        : 'Password changed.');
      passwordChanged();
    } catch (e) {
      setError(adminError(e));
    } finally {
      setBusy(false);
    }
  };

  return (
    <Card style={{ gap: theme.space(1.5), marginTop: first ? theme.space(4) : 0 }}>
      <Text variant="title">{first ? 'Choose your own password' : 'Change password'}</Text>
      {first ? (
        <Notice tone="info">You signed in with a first (temporary) password. Please choose your own password before you continue.</Notice>
      ) : null}
      <TextField label={first ? 'Temporary password' : 'Current password'} value={current} onChangeText={setCurrent} secureTextEntry autoComplete="current-password" />
      <TextField
        label="New password"
        value={next}
        onChangeText={setNext}
        secureTextEntry
        autoComplete="new-password"
        hint={`At least ${ADMIN_PASSWORD_MIN_LENGTH} characters. A short sentence is easy to remember and hard to guess.`}
        error={tooShort ? `Use at least ${ADMIN_PASSWORD_MIN_LENGTH} characters.` : null}
      />
      <TextField
        label="Repeat new password"
        value={repeat}
        onChangeText={setRepeat}
        secureTextEntry
        autoComplete="new-password"
        onSubmitEditing={() => void save()}
        error={mismatch ? 'The passwords are not the same.' : null}
      />
      {error ? <Notice tone="danger">{error}</Notice> : null}
      {done ? <Notice tone="ok">{done}</Notice> : null}
      <Button label="Save new password" icon="key" onPress={() => void save()} busy={busy} disabled={!canSave} />
      {first ? <Button label="Sign out" variant="ghost" icon="logout" onPress={() => void signOut()} /> : (
        <Text variant="muted">{`Changing the password signs out your other devices. You are signed out automatically after ${ADMIN_SESSION_IDLE_MINUTES} minutes without activity.`}</Text>
      )}
    </Card>
  );
}
