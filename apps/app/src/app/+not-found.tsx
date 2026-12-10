import { useRouter } from 'expo-router';
import { Button, EmptyState, Screen } from '@/components/ui';
import { useI18n } from '@/i18n/I18nProvider';

export default function NotFound() {
  const { t } = useI18n();
  const router = useRouter();
  return (
    <Screen>
      <EmptyState icon="x" title={t('notFound.heading')}>
        <Button label={t('notFound.back')} variant="secondary" onPress={() => router.replace('/')} />
      </EmptyState>
    </Screen>
  );
}
