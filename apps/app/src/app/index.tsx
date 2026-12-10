import { useEffect, useState } from 'react';
import { Platform } from 'react-native';
import { Redirect, useRouter } from 'expo-router';
import { ActionRow, Card, Hero, HeroText, Loading, MetaLine, Screen, Text } from '@/components/ui';
import { useI18n } from '@/i18n/I18nProvider';
import { loadInviteToken } from '@/lib/inviteStorage';

/**
 * Opening the native app goes straight to the saved invitation (4.4), but only once per app
 * start: when the guest taps "Home" later, they stay here and get "Open my invitation" instead
 * of being bounced back to the ticket.
 */
let autoOpenedThisLaunch = false;

/**
 * Start screen: own invitation (app) and code entry. The team area is not linked here: staff open
 * /staff directly (bookmark, or the team QR code on the door sheet), or tap the version line in
 * Settings 7 times in the app.
 */
export default function Home() {
  const { t } = useI18n();
  const router = useRouter();
  const [stored, setStored] = useState<string | null | undefined>(Platform.OS === 'web' ? null : undefined);
  const [redirect] = useState(() => !autoOpenedThisLaunch);

  useEffect(() => {
    if (Platform.OS === 'web') return;
    loadInviteToken()
      .then(setStored)
      .catch(() => setStored(null));
  }, []);

  if (stored === undefined) return <Screen showHome={false}><Loading label={t('invite.loading')} /></Screen>;
  if (stored && redirect) {
    autoOpenedThisLaunch = true;
    return <Redirect href={{ pathname: '/i/[token]', params: { token: stored } }} />;
  }
  autoOpenedThisLaunch = true;

  return (
    <Screen showHome={false}>
      <Hero>
        <HeroText variant="overline">{t('invite.badge')}</HeroText>
        <HeroText variant="title">{t('home.heading')}</HeroText>
        <HeroText>{t('home.tagline')}</HeroText>
      </Hero>
      {stored ? (
        <ActionRow
          icon="ticket"
          label={t('home.openInvite')}
          sub={t('home.openInviteSub')}
          tone="primary"
          onPress={() => router.push({ pathname: '/i/[token]', params: { token: stored } })}
        />
      ) : (
        <Card>
          <Text variant="title">{t('home.haveLink')}</Text>
          <MetaLine icon="ticket">{t('home.haveLinkBody')}</MetaLine>
        </Card>
      )}
      <ActionRow icon="key" label={t('home.enterCode')} sub={t('code.body')} tone={stored ? 'default' : 'primary'} onPress={() => router.push('/code')} />
    </Screen>
  );
}
