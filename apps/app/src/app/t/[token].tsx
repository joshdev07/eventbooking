import { Screen, Text } from '@/components/ui';
import { useI18n } from '@/i18n/I18nProvider';

/**
 * /t/{ticket_token}: what a normal phone camera opens when it reads a guest's QR code (T-17).
 * Deliberately harmless: no API call, no personal data. Not associated with the app.
 */
export default function PublicTicketPage() {
  const { t } = useI18n();
  return (
    <Screen>
      <Text variant="heading">{t('ticket.public.heading')}</Text>
      <Text>{t('ticket.public.body')}</Text>
    </Screen>
  );
}
