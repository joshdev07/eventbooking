import { Platform } from 'react-native';
import { Redirect, Stack } from 'expo-router';
import Head from 'expo-router/head';
import { AdminProvider } from '@/features/admin/AdminProvider';

/**
 * Admin portal: web only (desktop browser). The native apps never show it; a deep link to
 * /admin in the app goes to the start screen. Not linked from any guest or team page.
 */
export default function AdminLayout() {
  if (Platform.OS !== 'web') return <Redirect href="/" />;
  return (
    <AdminProvider>
      <Head>
        <title>Event Pass Admin</title>
        <meta name="robots" content="noindex, nofollow" />
      </Head>
      <Stack screenOptions={{ headerShown: false }} />
    </AdminProvider>
  );
}
