import { getCalendars, getLocales } from 'expo-localization';
import type { Locale } from '@event-pass/schema/constants';
import { defaultLocaleFor, regionFromLanguageTag } from '@event-pass/schema/locale';

/**
 * Language from the device's region settings (Settings > Language & Region on the phone,
 * browser language on the web). Europe -> German, elsewhere -> English. No GPS.
 */
export function detectDeviceLocale(): Locale {
  try {
    const first = getLocales()[0];
    const regionCode = first?.regionCode ?? regionFromLanguageTag(first?.languageTag);
    const timeZone = getCalendars()[0]?.timeZone ?? Intl.DateTimeFormat().resolvedOptions().timeZone;
    return defaultLocaleFor({ regionCode, timeZone });
  } catch {
    return 'en';
  }
}
