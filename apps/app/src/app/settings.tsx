import { useRef } from 'react';
import { Pressable } from 'react-native';
import Constants from 'expo-constants';
import { useRouter } from 'expo-router';
import { Card, Choice, Screen, Text } from '@/components/ui';
import { useI18n, type LanguagePreference } from '@/i18n/I18nProvider';
import { detectDeviceLocale } from '@/i18n/detect';

/** Taps on the version line that open the team area (no visible "Team" entry for guests). */
const TEAM_TAPS = 7;
const TAP_WINDOW_MS = 3000;

/** Settings: language. "Automatic" follows the device region (Europe -> German, elsewhere -> English). */
export default function Settings() {
  const { t, preference, setPreference } = useI18n();
  const router = useRouter();
  const auto = detectDeviceLocale() === 'de' ? t('settings.german') : t('settings.english');
  const taps = useRef<number[]>([]);

  // Hidden team entry for the native app: 7 quick taps on the version line open /staff.
  // Not a security measure (the PIN is); it only keeps the door area out of the guest's way.
  const onVersionTap = () => {
    const now = Date.now();
    taps.current = [...taps.current.filter((ts) => now - ts < TAP_WINDOW_MS), now];
    if (taps.current.length >= TEAM_TAPS) {
      taps.current = [];
      router.push('/staff');
    }
  };

  return (
    <Screen
      showSettings={false}
      title={t('settings.heading')}
      onBack={() => (router.canGoBack() ? router.back() : router.replace('/'))}
    >
      <Card>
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
      </Card>
      <Pressable onPress={onVersionTap} accessible={false} style={{ alignSelf: 'center', padding: 12 }}>
        <Text variant="muted">{t('settings.version', { version: Constants.expoConfig?.version ?? '' })}</Text>
      </Pressable>
    </Screen>
  );
}
