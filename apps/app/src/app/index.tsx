import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { Button, Loading, Screen, Text } from '@/components/ui';
import { useI18n } from '@/i18n/I18nProvider';
import { loadInviteToken } from '@/lib/inviteStorage';

/**
 * Start screen. In the native app a stored invitation opens the guest directly (4.4);
 * otherwise the guest is asked for the code. On the web the personal link is the entry point.
 */
export default function Home() {
  const { t } = useI18n();
  const router = useRouter();
  const [stored, setStored] = useState<string | null | undefined>(Platform.OS === 'web' ? null : undefined);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    loadInviteToken()
      .then(setStored)
      .catch(() => setStored(null));
  }, []);

  if (stored === undefined) return <Screen><Loading label={t('invite.loading')} /></Screen>;
  if (stored) return <Redirect href={{ pathname: '/i/[token]', params: { token: stored } }} />;

  return (
    <Screen>
      <Text variant="display">{t('home.heading')}</Text>
      <Text>{t('home.body')}</Text>
      <Button label={t('home.enterCode')} onPress={() => router.push('/code')} />
      <Button label={t('home.team')} variant="secondary" onPress={() => router.push('/staff')} />
    </Screen>
  );
}
