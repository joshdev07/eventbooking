import { useRef, useState, type ReactNode } from 'react';
import { Modal, Pressable, useWindowDimensions, View, type HostInstance } from 'react-native';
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
  return <SignedInFrame title={title} onBack={onBack}>{children}</SignedInFrame>;
}

/** Below this width the menu folds into a menu icon and a profile button in the top bar (phones, small tablets). */
const NARROW_MENU = 768;

type Page = { label: string; href: '/admin' | '/admin/new' | '/admin/settings'; icon: 'calendar' | 'plus' | 'settings' };
const PAGES: Page[] = [
  { label: 'Events', href: '/admin', icon: 'calendar' },
  { label: 'New event', href: '/admin/new', icon: 'plus' },
  { label: 'Settings', href: '/admin/settings', icon: 'settings' },
];
/** Phones: the menu icon holds the pages; Settings sits in the profile menu instead. */
const MENU_PAGES = PAGES.filter((p) => p.href !== '/admin/settings');

function SignedInFrame({ title, onBack, children }: { title?: string; onBack?: () => void; children: ReactNode }) {
  const { width } = useWindowDimensions();
  const narrow = width < NARROW_MENU;
  return (
    <Screen wide showSettings={false} showHome={false} title={title} onBack={onBack} headerRight={narrow ? <PhoneMenus /> : undefined}>
      {narrow ? null : <WideMenu />}
      {children}
    </Screen>
  );
}

/** Phones: menu icon (pages) and profile button (email, settings, sign out), each opening a popover. */
function PhoneMenus() {
  const { theme } = useTheme();
  const router = useRouter();
  const path = usePathname();
  const { account, signOut } = useAdmin();
  const [open, setOpen] = useState<'menu' | 'profile' | null>(null);
  const close = () => setOpen(null);
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(0.5) }}>
      <Popover
        label="Menu"
        open={open === 'menu'}
        onOpen={() => setOpen('menu')}
        onClose={close}
        trigger={<Icon name={open === 'menu' ? 'x' : 'menu'} size={22} color={theme.colors.text} />}
      >
        {MENU_PAGES.map((p) => (
          <MenuRow key={p.href} label={p.label} icon={p.icon} current={path === p.href} onPress={() => { close(); router.push(p.href); }} />
        ))}
      </Popover>
      <Popover
        label="Profile"
        open={open === 'profile'}
        onOpen={() => setOpen('profile')}
        onClose={close}
        trigger={
          <View style={{ width: 34, height: 34, borderRadius: 17, alignItems: 'center', justifyContent: 'center', backgroundColor: theme.colors.primarySoft }}>
            <Icon name="user" size={20} color={theme.colors.primary} />
          </View>
        }
      >
        <View style={{ paddingHorizontal: theme.space(1.25), paddingVertical: theme.space(0.75), gap: 2 }}>
          <Text variant="label" style={{ fontSize: theme.font.small }}>Signed in as</Text>
          <Text variant="muted" numberOfLines={1} style={{ fontSize: theme.font.small }}>{account?.email}</Text>
        </View>
        <Divider />
        <MenuRow label="Settings" icon="settings" current={path === '/admin/settings'} onPress={() => { close(); router.push('/admin/settings'); }} />
        <MenuRow label="Sign out" icon="logout" onPress={() => { close(); void signOut(); }} />
      </Popover>
    </View>
  );
}

/**
 * Round button in the top bar that opens a small floating card right under it (over the page, not
 * pushing it down). A tap outside, Escape or the Android back button closes it.
 */
function Popover({ label, open, onOpen, onClose, trigger, children }: {
  label: string;
  open: boolean;
  onOpen: () => void;
  onClose: () => void;
  trigger: ReactNode;
  children: ReactNode;
}) {
  const { theme } = useTheme();
  const { width } = useWindowDimensions();
  const anchor = useRef<HostInstance>(null);
  const [pos, setPos] = useState<{ top: number; right: number } | null>(null);
  const show = () => {
    anchor.current?.measureInWindow((x, y, w, h) => {
      setPos({ top: y + h + 6, right: Math.max(theme.space(1), width - (x + w)) });
      onOpen();
    });
  };
  return (
    <>
      <View ref={anchor} collapsable={false}>
        <Pressable
          role="button"
          accessibilityLabel={label}
          aria-expanded={open}
          aria-haspopup="menu"
          onPress={() => (open ? onClose() : show())}
          hitSlop={4}
          style={({ pressed }) => ({
            width: 44,
            height: 44,
            borderRadius: 22,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: pressed || open ? theme.colors.primarySoft : 'transparent',
          })}
        >
          {trigger}
        </Pressable>
      </View>
      <Modal transparent visible={open && !!pos} animationType="none" onRequestClose={onClose}>
        <Pressable accessibilityLabel="Close menu" onPress={onClose} style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} />
        {pos ? (
          <View role="menu" accessibilityLabel={label} style={{ position: 'absolute', top: pos.top, right: pos.right, width: 240, maxWidth: width - theme.space(2) }}>
            <Card padded={false} style={{ padding: theme.space(0.75), gap: 2 }}>{children}</Card>
          </View>
        ) : null}
      </Modal>
    </>
  );
}

function MenuRow({ label, icon, onPress, current = false }: { label: string; icon: IconName; onPress: () => void; current?: boolean }) {
  const { theme } = useTheme();
  return (
    <Pressable
      role="menuitem"
      accessibilityLabel={label}
      aria-current={current ? 'page' : undefined}
      onPress={onPress}
      style={({ pressed }) => ({
        minHeight: 44,
        flexDirection: 'row',
        alignItems: 'center',
        gap: theme.space(1.25),
        paddingHorizontal: theme.space(1.25),
        borderRadius: theme.radius.sm,
        backgroundColor: current || pressed ? theme.colors.primarySoft : 'transparent',
      })}
    >
      <Icon name={icon} size={18} color={current ? theme.colors.primary : theme.colors.text} />
      <Text variant="label" style={{ fontSize: theme.font.small, color: current ? theme.colors.primary : theme.colors.text }}>{label}</Text>
    </Pressable>
  );
}

/** Wider screens: one row of page buttons, email and sign out. */
function WideMenu() {
  const { theme } = useTheme();
  const router = useRouter();
  const path = usePathname();
  const { account, signOut } = useAdmin();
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
      <Text variant="muted" numberOfLines={1} style={{ flexShrink: 1 }}>
        {account?.email}
      </Text>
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
