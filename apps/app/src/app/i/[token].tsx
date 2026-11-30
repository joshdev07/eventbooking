import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ApiRequestError, apiFetch } from '@/api/client';
import type { InviteDto } from '@/api/types';
import { Button, Loading, Screen, Text } from '@/components/ui';
import { Confirmation } from '@/features/invite/Confirmation';
import { RegistrationForm } from '@/features/invite/RegistrationForm';
import { useI18n } from '@/i18n/I18nProvider';
import { fullName } from '@/lib/format';
import { clearInviteToken, saveInviteToken } from '@/lib/inviteStorage';
import { clearTicket, loadTicket, type TicketDto } from '@/lib/ticketCache';
import { TicketView } from '@/features/invite/TicketCard';
import { useTheme } from '@/theme/ThemeProvider';

type State =
  | { kind: 'loading' }
  | { kind: 'invalid' }
  | { kind: 'offline'; cached: { ticket: TicketDto; eventName: string } | null }
  | { kind: 'ready'; invite: InviteDto };

/**
 * Personal invitation link /i/{invite_token} (Universal Link / App Link target):
 * welcome -> registration form -> confirmation (briefing 3.1).
 */
export default function Invite() {
  const { t, setOverrides } = useI18n();
  const { setEventTheme } = useTheme();
  const router = useRouter();
  const { token: rawToken } = useLocalSearchParams<{ token: string }>();
  const token = (rawToken ?? '').toUpperCase();
  const [state, setState] = useState<State>({ kind: 'loading' });
  const [editing, setEditing] = useState(false);
  const [notice, setNotice] = useState<string | null>(null);

  const load = useCallback(
    async (quiet = false) => {
      if (!quiet) setState({ kind: 'loading' });
      try {
        const invite = await apiFetch<InviteDto>(`/v1/public/invites/${encodeURIComponent(token)}`);
        setEventTheme(invite.event.theme.colors, invite.event.theme.logo_url);
        setOverrides(invite.event.theme.texts ?? {});
        if (Platform.OS !== 'web') void saveInviteToken(token);
        // Cancelled elsewhere or QR withdrawn: never keep an outdated ticket for offline use.
        if (!invite.registration || !invite.event.qr_released) void clearTicket();
        setState({ kind: 'ready', invite });
      } catch (e) {
        if (e instanceof ApiRequestError && e.code === 'network_error') {
          // No network: show the saved ticket if there is one (briefing 3.4, T-36).
          setState({ kind: 'offline', cached: await loadTicket(token) });
        } else {
          // A stored token that stopped working must not trap the app on this screen.
          if (Platform.OS !== 'web') void clearInviteToken();
          setState({ kind: 'invalid' });
        }
      }
    },
    [token, setEventTheme, setOverrides],
  );

  useEffect(() => {
    void load();
  }, [load]);

  if (state.kind === 'loading') {
    return <Screen><Loading label={t('invite.loading')} /></Screen>;
  }
  if (state.kind === 'invalid') {
    return (
      <Screen>
        <Text role="alert">{t('error.invite')}</Text>
        <Button label={t('home.enterCode')} variant="secondary" onPress={() => router.replace('/code')} />
      </Screen>
    );
  }
  if (state.kind === 'offline') {
    return (
      <Screen>
        {state.cached ? (
          <>
            <Text variant="heading">{state.cached.eventName}</Text>
            <TicketView ticket={state.cached.ticket} offline />
          </>
        ) : null}
        <Text role="alert">{t('error.network')}</Text>
        <Button label={t('error.retry')} onPress={() => void load()} />
      </Screen>
    );
  }

  const { invite } = state;
  const name = fullName(invite.guest);
  const reg = invite.registration;
  const anyOpen = invite.days.some((d) => d.open);

  return (
    <Screen>
      <Text variant="display">{name ? t('invite.welcome', { name }) : t('invite.welcomeNoName')}</Text>
      <Text variant="heading">{invite.event.name}</Text>
      {invite.event.location_text ? <Text variant="muted">{invite.event.location_text}</Text> : null}
      {notice ? <Text accessibilityLiveRegion="polite">{notice}</Text> : null}

      {reg && !editing ? (
        <Confirmation
          token={token}
          invite={{ ...invite, registration: reg }}
          onEdit={() => {
            setNotice(null);
            setEditing(true);
          }}
          onCancelled={() => {
            setNotice(t('confirm.cancelled'));
            void load(true);
          }}
        />
      ) : !invite.event.registration_open ? (
        <Text>{t('invite.closed')}</Text>
      ) : !anyOpen && !reg ? (
        <Text>{t('invite.allFull')}</Text>
      ) : (
        <>
          {!reg ? <Text>{t('invite.intro')}</Text> : null}
          <RegistrationForm
            key={reg?.id ?? 'new'}
            token={token}
            invite={invite}
            onSaved={() => {
              setEditing(false);
              setNotice(null);
              void load(true);
            }}
            onStale={() => void load(true)}
            onCancelEdit={reg ? () => setEditing(false) : undefined}
          />
        </>
      )}
    </Screen>
  );
}
