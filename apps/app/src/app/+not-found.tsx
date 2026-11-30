import { useRouter } from 'expo-router';
import { Button, Screen, Text } from '@/components/ui';
import { useI18n } from '@/i18n/I18nProvider';

export default function NotFound() {
  const { t } = useI18n();
  const router = useRouter();
  return (
    <Screen>
      <Text variant="heading">{t('notFound.heading')}</Text>
      <Button label={t('notFound.back')} variant="secondary" onPress={() => router.replace('/')} />
    </Screen>
  );
}
