import { useRouter } from 'expo-router';
import { Choice, LinkButton, Screen, Text } from '@/components/ui';
import { useI18n, type LanguagePreference } from '@/i18n/I18nProvider';
import { detectDeviceLocale } from '@/i18n/detect';

/** Settings: language. "Automatic" follows the device region (Europe -> German, elsewhere -> English). */
export default function Settings() {
  const { t, preference, setPreference } = useI18n();
  const router = useRouter();
  const auto = detectDeviceLocale() === 'de' ? t('settings.german') : t('settings.english');

  return (
    <Screen showSettings={false}>
      <LinkButton label={`← ${t('nav.back')}`} onPress={() => (router.canGoBack() ? router.back() : router.replace('/'))} />
      <Text variant="heading">{t('settings.heading')}</Text>
      <Choice<LanguagePreference>
        label={t('settings.language')}
        value={preference}
        onChange={setPreference}
        options={[
          { value: 'auto', label: t('settings.languageAuto'), detail: t('settings.languageAutoHint', { current: auto }) },
          { value: 'de', label: t('settings.german') },
          { value: 'en', label: t('settings.english') },
        ]}
      />
    </Screen>
  );
}
