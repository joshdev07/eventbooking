import { useState } from 'react';
import { View } from 'react-native';
import { ApiRequestError, apiFetch } from '@/api/client';
import type { InviteDto } from '@/api/types';
import { Button, Card, ErrorText, Row, Text } from '@/components/ui';
import { useI18n } from '@/i18n/I18nProvider';
import { formatDay } from '@/lib/format';
import { clearTicket } from '@/lib/ticketCache';
import { TicketCard } from './TicketCard';
import { useTheme } from '@/theme/ThemeProvider';

interface Props {
  token: string;
  invite: InviteDto & { registration: NonNullable<InviteDto['registration']> };
  onEdit: () => void;
  onCancelled: () => void;
}

export function Confirmation({ token, invite, onEdit, onCancelled }: Props) {
  const { t, locale } = useI18n();
  const { theme } = useTheme();
  const [asking, setAsking] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const reg = invite.registration;
  const day = invite.days.find((d) => d.event_day_id === reg.event_day_id);
  const dayText = day?.label ? `${day.label} · ${formatDay(reg.day, locale)}` : formatDay(reg.day, locale);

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
      <Text variant="heading" accessibilityLiveRegion="polite">{t('confirm.heading')}</Text>
      <Card>
        <Row label={t('confirm.day')} value={dayText} />
        <Row label={t('confirm.party')} value={String(reg.party_size)} />
        <Row label={t('confirm.status')} value={t('confirm.statusRegistered')} />
      </Card>
      {invite.event.qr_released ? (
        <TicketCard token={token} eventName={invite.event.name} refreshKey={`${reg.id}:${reg.party_size}`} />
      ) : (
        <Text>{t('confirm.qrFollows')}</Text>
      )}
      {error ? <ErrorText>{error}</ErrorText> : null}
      {invite.event.registration_open ? <Button label={t('confirm.change')} variant="secondary" onPress={onEdit} /> : null}
      {asking ? (
        <Card>
          <Text role="alert">{t('confirm.cancelAsk')}</Text>
          <Button label={t('confirm.cancelYes')} variant="danger" onPress={cancel} busy={busy} />
          <Button label={t('confirm.cancelNo')} variant="secondary" onPress={() => setAsking(false)} />
        </Card>
      ) : (
        <Button label={t('confirm.cancel')} variant="secondary" onPress={() => setAsking(true)} />
      )}
    </View>
  );
}
