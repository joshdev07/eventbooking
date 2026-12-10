import { useEffect, useState } from 'react';
import { Platform, View } from 'react-native';
import { Button, Card, LinkButton, Text } from '@/components/ui';
import { useI18n } from '@/i18n/I18nProvider';
import {
  androidIntentUrl,
  customSchemeUrl,
  detectMobileOs,
  isInAppBrowser,
  storeUrlFor,
  type AppLinkConfig,
  type MobileOs,
} from '@/lib/appLinks';
import { useTheme } from '@/theme/ThemeProvider';

const CONFIG: AppLinkConfig = {
  scheme: process.env.EXPO_PUBLIC_APP_SCHEME || 'eventpass',
  androidPackage: process.env.EXPO_PUBLIC_ANDROID_PACKAGE || 'com.example.eventpass',
  iosStoreUrl: process.env.EXPO_PUBLIC_IOS_STORE_URL || undefined,
  androidStoreUrl: process.env.EXPO_PUBLIC_ANDROID_STORE_URL || undefined,
};

/**
 * Mobile web only (briefing 4.8): "Open in the app" and the store link. Never on desktop
 * (T-35: no prompt that blocks use) and never inside the native app. Never blocks the page:
 * the web flow below it is complete on its own.
 */
export function AppHint({ path }: { path: string }) {
  const { t } = useI18n();
  const { theme } = useTheme();
  const [env, setEnv] = useState<{ os: MobileOs; inApp: boolean } | null>(null);

  // Read the user agent after mount: the static HTML is built without a browser.
  useEffect(() => {
    if (Platform.OS !== 'web' || typeof navigator === 'undefined') return;
    setEnv({ os: detectMobileOs(navigator.userAgent, navigator.maxTouchPoints), inApp: isInAppBrowser(navigator.userAgent) });
  }, []);

  if (Platform.OS !== 'web' || !env?.os) return null;
  const os = env.os;
  const store = storeUrlFor(CONFIG, os);

  const openApp = () => {
    if (os === 'android') {
      window.location.href = androidIntentUrl(CONFIG, path);
      return;
    }
    // iOS: try the app; if the page is still visible shortly after, the app is not installed.
    const started = Date.now();
    window.location.href = customSchemeUrl(CONFIG, path);
    setTimeout(() => {
      if (document.visibilityState === 'visible' && Date.now() - started < 2500 && store) window.location.href = store;
    }, 1500);
  };

  return (
    <Card>
      <Text variant="label">{t('app.hintTitle')}</Text>
      <Text variant="muted">{env.inApp ? t('app.hintInApp') : t('app.hintBody')}</Text>
      <View style={{ gap: theme.space(1) }}>
        <Button label={t('app.open')} variant="secondary" onPress={openApp} />
        {store ? (
          <LinkButton
            label={os === 'ios' ? t('app.storeIos') : t('app.storeAndroid')}
            onPress={() => {
              window.location.href = store;
            }}
          />
        ) : null}
      </View>
    </Card>
  );
}
