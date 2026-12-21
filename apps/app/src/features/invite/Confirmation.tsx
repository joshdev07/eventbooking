import { useState } from 'react';
import { View } from 'react-native';
import { ApiRequestError, apiFetch } from '@/api/client';
import type { InviteDto } from '@/api/types';
import { Button, Card, Divider, ErrorText, Notice, Row, Text } from '@/components/ui';
import { Icon } from '@/components/Icon';
import { useI18n } from '@/i18n/I18nProvider';
import { formatDay, formatDayLabel } from '@/lib/format';
import { clearTicket } from '@/lib/ticketCache';
import { useTheme } from '@/theme/ThemeProvider';
import { TicketCard } from './TicketCard';

interface Props {
  token: string;
  invite: InviteDto & { registration: NonNullable<InviteDto['registration']> };
  onEdit: () => void;
  onCancelled: () => void;
}

/** Booking confirmed: success header, ticket (after release) or "QR follows", booking details, change/cancel. */
export function Confirmation({ token, invite, onEdit, onCancelled }: Props) {
  const { t, locale } = useI18n();
  const { theme } = useTheme();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reg = invite.registration;
  // Checked in at the door: the booking is final (the API refuses changes and cancellation too).
  const checkedIn = !!reg.checked_in_at;
  const day = invite.days.find((d) => d.event_day_id === reg.event_day_id);
  const dayText = day?.label ? `${formatDayLabel(day.label, locale)} · ${formatDay(reg.day, locale)}` : formatDay(reg.day, locale);

  const cancel = async () => {
    setBusy(true);
    setError(null);
    try {
      await apiFetch<void>(`/v1/public/invites/${token}/registration`, { method: 'DELETE' });
      await clearTicket();
      onCancelled();
    } catch (e) {
      setError(e instanceof ApiRequestError && e.code === 'network_error' ? t('error.network') : t('form.errorGeneric'));
    } finally {
      setBusy(false);
      setAsking(false);
    }
  };

  return (
    <View style={{ gap: theme.space(2) }}>
      <Card style={{ alignItems: 'center' }}>
        <View style={{ width: 56, height: 56, borderRadius: 28, backgroundColor: theme.colors.okSoft, alignItems: 'center', justifyContent: 'center' }}>
          <Icon name="check" size={30} color={theme.colors.ok} strokeWidth={3} />
        </View>
        <Text variant="heading" accessibilityLiveRegion="polite" style={{ textAlign: 'center' }}>{t('confirm.heading')}</Text>
        <Text variant="muted" style={{ textAlign: 'center', fontSize: theme.font.body }}>{t('confirm.subtitle')}</Text>
      </Card>

      {checkedIn ? <Notice tone="ok" icon="check">{t('confirm.checkedIn')}</Notice> : null}

      {invite.event.qr_released ? (
        <TicketCard token={token} eventName={invite.event.name} refreshKey={`${reg.id}:${reg.party_size}`} />
      ) : (
        <Notice tone="info" icon="ticket">{t('confirm.qrFollows')}</Notice>
      )}

      <Card>
        <Text variant="title">{t('confirm.details')}</Text>
        <Row icon="calendar" label={t('confirm.day')} value={dayText} />
        <Divider />
        <Row icon="users" label={t('confirm.party')} value={String(reg.party_size)} />
        <Divider />
        <Row icon="check" label={t('confirm.status')} value={checkedIn ? t('confirm.statusCheckedIn') : t('confirm.statusRegistered')} />
      </Card>

      {error ? <ErrorText>{error}</ErrorText> : null}
      {checkedIn ? null : asking ? (
        <Card>
          <Text role="alert">{t('confirm.cancelAsk')}</Text>
          <Button label={t('confirm.cancelYes')} variant="danger" onPress={cancel} busy={busy} />
          <Button label={t('confirm.cancelNo')} variant="secondary" onPress={() => setAsking(false)} />
        </Card>
      ) : (
        <View style={{ gap: theme.space(1) }}>
          {invite.event.registration_open ? <Button label={t('confirm.change')} variant="secondary" icon="calendar" onPress={onEdit} /> : null}
          <Button label={t('confirm.cancel')} variant="ghost" onPress={() => setAsking(true)} />
        </View>
      )}
    </View>
  );
}
