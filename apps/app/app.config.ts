import type { ConfigContext, ExpoConfig } from 'expo/config';

/**
 * Store-facing identity is neutral (no customer name, briefing 1 and 5).
 * Domain, bundle id, package and scheme are placeholders until OPEN-2 is decided;
 * they are read from apps/app/.env (see .env.example).
 */
const APP_DOMAIN = process.env.APP_DOMAIN ?? 'localhost';
const IOS_BUNDLE_ID = process.env.IOS_BUNDLE_ID ?? 'com.example.eventpass';
const ANDROID_PACKAGE = process.env.ANDROID_PACKAGE ?? 'com.example.eventpass';
const APP_SCHEME = process.env.APP_SCHEME ?? 'eventpass';
const APP_NAME = process.env.APP_NAME ?? 'Event Pass'; // OPEN-3

export default ({ config }: ConfigContext): ExpoConfig => ({
  ...config,
  name: APP_NAME,
  slug: 'event-pass',
  version: '0.1.0',
  orientation: 'portrait',
  icon: './assets/icon.png',
  userInterfaceStyle: 'light',
  scheme: APP_SCHEME,
  ios: {
    bundleIdentifier: IOS_BUNDLE_ID,
    supportsTablet: true,
    associatedDomains: [`applinks:${APP_DOMAIN}`],
    infoPlist: {
      ITSAppUsesNonExemptEncryption: false,
    },
  },
  android: {
    package: ANDROID_PACKAGE,
    adaptiveIcon: {
      backgroundColor: '#3730A3',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    // Only what the app uses: network, camera (team scanner), vibration (scan result).
    // Expo's defaults would add these; they are not needed and would have to be declared in the
    // Play data safety form (briefing 8.8).
    blockedPermissions: [
      'android.permission.SYSTEM_ALERT_WINDOW',
      'android.permission.READ_EXTERNAL_STORAGE',
      'android.permission.WRITE_EXTERNAL_STORAGE',
      'android.permission.RECORD_AUDIO',
    ],
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [
          { scheme: 'https', host: APP_DOMAIN, pathPrefix: '/i/' },
          { scheme: 'https', host: APP_DOMAIN, path: '/code' },
          // Team area: staff open it from the team QR code on the door sheet (not linked for guests).
          { scheme: 'https', host: APP_DOMAIN, path: '/staff' },
        ],
        category: ['BROWSABLE', 'DEFAULT'],
      },
    ],
  },
  web: {
    output: 'static',
    favicon: './assets/favicon.png',
  },
  plugins: [
    // No /_sitemap page in the build: it lists all routes and is a development aid only.
    ['expo-router', { sitemap: false }],
    // Local release builds (no EAS) sign with our own key: see plugins/withReleaseSigning.js.
    './plugins/withReleaseSigning',
    'expo-secure-store',
    'expo-localization',
    // Local notifications only (e.g. "Day list downloaded"); no push service.
    ['expo-notifications', { icon: './assets/android-icon-monochrome.png' }],
    [
      'expo-camera',
      {
        // Only the team area uses the camera (entrance scanning); guests never need it.
        cameraPermission: 'The team area uses the camera to scan entrance QR codes.',
        microphonePermission: false,
        recordAudioAndroid: false,
        barcodeScannerEnabled: true,
      },
    ],
  ],
  experiments: {
    typedRoutes: true,
  },
  extra: {
    // EAS (Expo build service) project; not a secret.
    eas: { projectId: 'a503b82f-cf75-47a7-9c11-8b4f031c77dc' },
  },
});
