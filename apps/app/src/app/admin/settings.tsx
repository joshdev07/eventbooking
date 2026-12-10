import { useCallback, useEffect, useState } from 'react';
import { View } from 'react-native';
import { useRouter } from 'expo-router';
import { ADMIN_SESSION_IDLE_MINUTES, ADMIN_SESSION_MAX_HOURS } from '@event-pass/schema/constants';
import { Badge, Button, Loading, Notice, Text } from '@/components/ui';
import { AdminFrame, ChangePasswordForm } from '@/features/admin/AdminFrame';
import { adminError, useAdmin } from '@/features/admin/AdminProvider';
import { ConfirmButton, formatDateTime, Section } from '@/features/admin/parts';
import { useTheme } from '@/theme/ThemeProvider';

interface SessionRow {
  id: string;
  current: boolean;
  user_agent: string | null;
  created_at: string;
  last_seen_at: string;
  expires_at: string;
}

/** "Chrome on Windows" from a user agent string; good enough to recognise a device. */
function deviceName(ua: string | null): string {
  if (!ua) return 'Unknown device';
  const browser = /Edg\//.test(ua) ? 'Edge' : /Firefox\//.test(ua) ? 'Firefox' : /Chrome\//.test(ua) ? 'Chrome' : /Safari\//.test(ua) ? 'Safari' : 'Browser';
  const os = /Windows/.test(ua) ? 'Windows' : /Mac OS X/.test(ua) ? 'macOS' : /Android/.test(ua) ? 'Android' : /iPhone|iPad/.test(ua) ? 'iOS' : /Linux/.test(ua) ? 'Linux' : '';
  return os ? `${browser} on ${os}` : browser;
}

/** /admin/settings: own password and signed-in devices. */
export default function AdminSettings() {
  const router = useRouter();
  return (
    <AdminFrame title="Settings" onBack={() => (router.canGoBack() ? router.back() : router.replace('/admin'))}>
      <ChangePasswordForm />
      <Sessions />
    </AdminFrame>
  );
}

function Sessions() {
  const { theme } = useTheme();
  const { adminFetch } = useAdmin();
  const [rows, setRows] = useState<SessionRow[] | null>(null);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'danger'; text: string } | null>(null);
  const tz = Intl.DateTimeFormat().resolvedOptions().timeZone;

  const load = useCallback(async () => {
    try {
      setRows((await adminFetch<{ items: SessionRow[] }>('/v1/admin/auth/sessions')).items);
    } catch (e) {
      setMsg({ tone: 'danger', text: adminError(e) });
    }
  }, [adminFetch]);

  useEffect(() => {
    void load();
  }, [load]);

  const endOne = async (id: string) => {
    try {
      await adminFetch(`/v1/admin/auth/sessions/${id}`, { method: 'DELETE' });
      setMsg({ tone: 'ok', text: 'That device was signed out.' });
      await load();
    } catch (e) {
      setMsg({ tone: 'danger', text: adminError(e) });
    }
  };

  const endOthers = async () => {
    try {
      const r = await adminFetch<{ ended: number }>('/v1/admin/auth/sessions/end-others', { method: 'POST' });
      setMsg({ tone: 'ok', text: r.ended ? `${r.ended} other device(s) signed out.` : 'No other devices were signed in.' });
      await load();
    } catch (e) {
      setMsg({ tone: 'danger', text: adminError(e) });
    }
  };

  const others = rows?.filter((r) => !r.current).length ?? 0;
  return (
    <Section
      title="Signed-in devices"
      sub={`Signed out automatically after ${ADMIN_SESSION_IDLE_MINUTES} minutes without activity, and at the latest ${ADMIN_SESSION_MAX_HOURS} hours after sign-in.`}
    >
      {msg ? <Notice tone={msg.tone}>{msg.text}</Notice> : null}
      {!rows ? <Loading label="Loading…" /> : null}
      {rows?.map((s) => (
        <View key={s.id} style={{ flexDirection: 'row', alignItems: 'center', gap: theme.space(1.5), flexWrap: 'wrap', paddingVertical: theme.space(0.5) }}>
          <View style={{ flex: 1, minWidth: 220, gap: 2 }}>
            <View style={{ flexDirection: 'row', gap: theme.space(1), alignItems: 'center' }}>
              <Text variant="label">{deviceName(s.user_agent)}</Text>
              {s.current ? <Badge tone="ok">This device</Badge> : null}
            </View>
            <Text variant="muted">{`Signed in ${formatDateTime(s.created_at, tz)} · last active ${formatDateTime(s.last_seen_at, tz)}`}</Text>
          </View>
          {!s.current ? <Button label="Sign out" variant="ghost" icon="logout" onPress={() => void endOne(s.id)} /> : null}
        </View>
      ))}
      {others > 0 ? (
        <ConfirmButton
          label="Sign out all other devices"
          question={`Sign out ${others} other device(s)? This device stays signed in.`}
          confirmLabel="Yes, sign them out"
          variant="danger"
          icon="logout"
          onConfirm={endOthers}
        />
      ) : null}
    </Section>
  );
}
