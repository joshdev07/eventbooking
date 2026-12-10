import { useEffect, useState } from 'react';
import { View } from 'react-native';
import { ApiRequestError, apiFetch } from '@/api/client';
import { Badge, Loading, Text } from '@/components/ui';
import { QrCode } from '@/components/QrCode';
import { useI18n } from '@/i18n/I18nProvider';
import { formatDay } from '@/lib/format';
import { loadTicket, saveTicket, type TicketDto } from '@/lib/ticketCache';
import { useTheme } from '@/theme/ThemeProvider';

/** The tear-off line of a paper ticket: notches at both edges and a dashed line between them. */
function Perforation() {
  const { theme } = useTheme();
  return (
    <View style={{ flexDirection: 'row', alignItems: 'center', height: 24, marginHorizontal: -theme.space(2.5) }}>
      <View style={{ width: 24, height: 24, borderRadius: 12, marginLeft: -12, backgroundColor: theme.colors.background }} />
      <View style={{ flex: 1, flexDirection: 'row', justifyContent: 'space-between', paddingHorizontal: 6, overflow: 'hidden' }}>
        {Array.from({ length: 24 }, (_, i) => (
          <View key={i} style={{ width: 6, height: 2, borderRadius: 1, backgroundColor: theme.colors.line }} />
        ))}
      </View>
      <View style={{ width: 24, height: 24, borderRadius: 12, marginRight: -12, backgroundColor: theme.colors.background }} />
    </View>
  );
}

function Field({ label, value }: { label: string; value: string }) {
  const { theme } = useTheme();
  return (
    <View style={{ flexBasis: '45%', flexGrow: 1, gap: 2 }}>
      <Text variant="overline" style={{ fontSize: 11 }}>{label.toUpperCase()}</Text>
      <Text variant="label" style={{ fontSize: theme.font.title }}>{value}</Text>
    </View>
  );
}

/** The ticket itself, styled like an admission ticket: QR on top, details below the tear-off line. */
export function TicketView({ ticket, offline, eventName }: { ticket: TicketDto; offline: boolean; eventName?: string }) {
  const { t, locale } = useI18n();
  const { theme } = useTheme();
  return (
    <View style={[{ backgroundColor: theme.colors.card, borderRadius: theme.radius.lg, paddingHorizontal: theme.space(2.5), paddingVertical: theme.space(2.5), overflow: 'hidden' }, theme.shadow]}>
      <View style={{ alignItems: 'center', gap: theme.space(1) }}>
        <Text variant="overline" style={{ color: theme.colors.primary }}>{t('ticket.overline')}</Text>
        {eventName ? <Text variant="title" style={{ textAlign: 'center' }}>{eventName}</Text> : null}
        <View style={{ padding: theme.space(1), backgroundColor: '#FFFFFF', borderRadius: theme.radius.md }}>
          <QrCode value={ticket.qr_text} size={232} label={t('ticket.qrLabel')} />
        </View>
        <Text variant="muted" style={{ textAlign: 'center' }}>{t('ticket.show')}</Text>
        {offline ? <Badge tone="warning">{t('ticket.offline')}</Badge> : null}
      </View>
      <Perforation />
      <View style={{ flexDirection: 'row', flexWrap: 'wrap', rowGap: theme.space(1.5), columnGap: theme.space(2) }}>
        <Field label={t('ticket.name')} value={ticket.name} />
        <Field label={t('confirm.party')} value={String(ticket.party_size)} />
        <Field label={t('confirm.day')} value={formatDay(ticket.day, locale)} />
        {ticket.company ? <Field label={t('form.company')} value={ticket.company} /> : null}
      </View>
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
  return <TicketView ticket={state.ticket} offline={state.offline} eventName={eventName} />;
}
