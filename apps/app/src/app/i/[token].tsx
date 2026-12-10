import { useCallback, useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { useLocalSearchParams, useRouter } from 'expo-router';
import { ApiRequestError, apiFetch } from '@/api/client';
import type { InviteDto } from '@/api/types';
import { AppHint } from '@/components/AppHint';
import { Button, EmptyState, Loading, Notice, Screen } from '@/components/ui';
import { Confirmation } from '@/features/invite/Confirmation';
import { EventHero } from '@/features/invite/EventHero';
import { RegistrationForm } from '@/features/invite/RegistrationForm';
import { TicketView } from '@/features/invite/TicketCard';
import { useI18n } from '@/i18n/I18nProvider';
import { clearInviteToken, saveInviteToken } from '@/lib/inviteStorage';
import { clearTicket, loadTicket, type TicketDto } from '@/lib/ticketCache';
import { useTheme } from '@/theme/ThemeProvider';

type State =
  | { kind: 'loading' }
  | { kind: 'invalid' }
  | { kind: 'offline'; cached: { ticket: TicketDto; eventName: string } | null }
  | { kind: 'ready'; invite: InviteDto; forToken: string };

/**
 * Personal invitation link /i/{invite_token} (Universal Link / App Link target):
 * event header -> booking (date tiles, people, details, consent) -> confirmation and ticket (briefing 3.1).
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
        setState({ kind: 'ready', invite, forToken: token });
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
    setEditing(false);
    setNotice(null);
    void load();
  }, [load]);

  // Another invitation opened while this screen is mounted (e.g. a second link tapped in the app):
  // never show the previous guest's data with the new token, not even for one render.
  if (state.kind === 'loading' || (state.kind === 'ready' && state.forToken !== token)) {
    return <Screen><Loading label={t('invite.loading')} /></Screen>;
  }

  if (state.kind === 'invalid') {
    return (
      <Screen>
        <EmptyState icon="ticket" title={t('notFound.heading')} body={t('error.invite')}>
          <Button label={t('home.enterCode')} icon="key" onPress={() => router.replace('/code')} />
        </EmptyState>
      </Screen>
    );
  }

  if (state.kind === 'offline') {
    return (
      <Screen>
        {state.cached ? <TicketView ticket={state.cached.ticket} offline eventName={state.cached.eventName} /> : null}
        <EmptyState icon="wifiOff" title={t('error.network')}>
          <Button label={t('error.retry')} onPress={() => void load()} />
        </EmptyState>
      </Screen>
    );
  }

  const { invite } = state;
  const reg = invite.registration;
  const anyOpen = invite.days.some((d) => d.open);
  const appHint = <AppHint path={`/i/${token}`} />;
  const noticeEl = notice ? <Notice tone="ok">{notice}</Notice> : null;

  if (reg && !editing) {
    return (
      <Screen>
        <EventHero invite={invite} />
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
        {appHint}
      </Screen>
    );
  }

  if (!invite.event.registration_open || (!anyOpen && !reg)) {
    return (
      <Screen>
        <EventHero invite={invite} />
        {noticeEl}
        <Notice tone="warning" icon="calendar">{!invite.event.registration_open ? t('invite.closed') : t('invite.allFull')}</Notice>
        {appHint}
      </Screen>
    );
  }

  return (
    <RegistrationForm
      key={reg?.id ?? 'new'}
      token={token}
      invite={invite}
      header={
        <>
          <EventHero invite={invite} />
          {noticeEl}
        </>
      }
      after={appHint}
      onSaved={() => {
        setEditing(false);
        setNotice(null);
        void load(true);
      }}
      onStale={() => void load(true)}
      onCancelEdit={reg ? () => setEditing(false) : undefined}
    />
  );
}
