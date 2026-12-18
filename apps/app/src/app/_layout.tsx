import { Platform } from 'react-native';
import { Stack } from 'expo-router';
import Head from 'expo-router/head';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { I18nProvider, useI18n } from '@/i18n/I18nProvider';
import { ThemeProvider } from '@/theme/ThemeProvider';

export default function RootLayout() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <I18nProvider>
          <PageTitle />
          <StatusBar style="dark" />
          <Stack screenOptions={{ headerShown: false }} />
        </I18nProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}

/** Browser tab title; without one, tabs and history show the address with the guest's personal link. */
function PageTitle() {
  const { t } = useI18n();
  if (Platform.OS !== 'web') return null;
  return (
    <Head>
      <title>{t('app.title')}</title>
    </Head>
  );
}
