import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { ApiRequestError, apiFetch } from '@/api/client';
import { Card, Loading, Row, Text } from '@/components/ui';
import { QrCode } from '@/components/QrCode';
import { useI18n } from '@/i18n/I18nProvider';
import { formatDay } from '@/lib/format';
import { loadTicket, saveTicket, type TicketDto } from '@/lib/ticketCache';
import { useTheme } from '@/theme/ThemeProvider';

/** The ticket itself: QR code plus name, day and party size. Used online and offline. */
export function TicketView({ ticket, offline }: { ticket: TicketDto; offline: boolean }) {
  const { t, locale } = useI18n();
  const { theme } = useTheme();
  return (
    <View style={{ gap: theme.space(1.5) }}>
      <Text variant="heading">{t('ticket.heading')}</Text>
      <Text>{t('ticket.show')}</Text>
      <QrCode value={ticket.qr_text} size={260} label={t('ticket.qrLabel')} />
      <Card>
        <Row label={t('ticket.name')} value={ticket.name} />
        {ticket.company ? <Row label={t('form.company')} value={ticket.company} /> : null}
        <Row label={t('confirm.day')} value={formatDay(ticket.day, locale)} />
        <Row label={t('confirm.party')} value={String(ticket.party_size)} />
      </Card>
      {offline ? <Text variant="muted">{t('ticket.offline')}</Text> : null}
    </View>
  );
}

/**
 * QR ticket (briefing 3.1, 3.3): loaded after release, then cached for offline display.
 * `refreshKey` changes whenever the registration changes, so a stale QR code is never shown.
 */
export function TicketCard({ token, eventName, refreshKey }: { token: string; eventName: string; refreshKey: string }) {
  const { t } = useI18n();
  const [state, setState] = useState<{ ticket: TicketDto; offline: boolean } | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      try {
        const fresh = await apiFetch<TicketDto>(`/v1/public/invites/${token}/ticket`);
        if (cancelled) return;
        setState({ ticket: fresh, offline: false });
        await saveTicket(token, eventName, fresh);
      } catch (e) {
        if (cancelled || !(e instanceof ApiRequestError) || e.code !== 'network_error') return;
        const cached = await loadTicket(token);
        if (!cancelled && cached) setState({ ticket: cached.ticket, offline: true });
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [token, eventName, refreshKey]);

  if (!state) return <Loading label={t('ticket.loading')} />;
  return <TicketView ticket={state.ticket} offline={state.offline} />;
}
