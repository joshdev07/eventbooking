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
      backgroundColor: '#FFFFFF',
      foregroundImage: './assets/android-icon-foreground.png',
      backgroundImage: './assets/android-icon-background.png',
      monochromeImage: './assets/android-icon-monochrome.png',
    },
    predictiveBackGestureEnabled: false,
    intentFilters: [
      {
        action: 'VIEW',
        autoVerify: true,
        data: [
          { scheme: 'https', host: APP_DOMAIN, pathPrefix: '/i/' },
          { scheme: 'https', host: APP_DOMAIN, path: '/code' },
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
    'expo-router',
    'expo-secure-store',
    'expo-localization',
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
});
