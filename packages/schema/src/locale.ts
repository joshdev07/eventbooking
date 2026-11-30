/**
 * Default UI language from the device's region settings (no GPS, no permission needed):
 * a European region -> German, anywhere else -> English. A language the user picked in
 * the settings always wins over this default.
 */
import type { Locale } from './constants.js';

/** ISO 3166-1 alpha-2 codes of European countries and territories. */
export const EUROPE_REGION_CODES: ReadonlySet<string> = new Set([
  'AD', 'AL', 'AT', 'AX', 'BA', 'BE', 'BG', 'BY', 'CH', 'CY', 'CZ', 'DE', 'DK', 'EE', 'ES', 'FI',
  'FO', 'FR', 'GB', 'GG', 'GI', 'GR', 'HR', 'HU', 'IE', 'IM', 'IS', 'IT', 'JE', 'LI', 'LT', 'LU',
  'LV', 'MC', 'MD', 'ME', 'MK', 'MT', 'NL', 'NO', 'PL', 'PT', 'RO', 'RS', 'RU', 'SE', 'SI', 'SJ',
  'SK', 'SM', 'UA', 'VA', 'XK',
]);

/** Atlantic timezones that belong to European countries (Canaries, Madeira, Faroe, Iceland). */
const EUROPEAN_ATLANTIC_ZONES = new Set(['Atlantic/Canary', 'Atlantic/Madeira', 'Atlantic/Faroe', 'Atlantic/Reykjavik']);

export function isEuropeanRegion(regionCode: string | null | undefined): boolean {
  return !!regionCode && EUROPE_REGION_CODES.has(regionCode.toUpperCase());
}

export function isEuropeanTimeZone(timeZone: string | null | undefined): boolean {
  if (!timeZone) return false;
  return timeZone.startsWith('Europe/') || EUROPEAN_ATLANTIC_ZONES.has(timeZone);
}

/**
 * Region code decides; the timezone is only a fallback when the device reports no region
 * (some browsers send just "en" or "de" without a country).
 */
export function defaultLocaleFor(input: { regionCode?: string | null; timeZone?: string | null }): Locale {
  if (input.regionCode) return isEuropeanRegion(input.regionCode) ? 'de' : 'en';
  return isEuropeanTimeZone(input.timeZone) ? 'de' : 'en';
}

/** Extract the region from a BCP 47 tag like "en-GB" or "zh-Hant-TW". */
export function regionFromLanguageTag(tag: string | null | undefined): string | null {
  if (!tag) return null;
  const parts = tag.replace('_', '-').split('-');
  for (const part of parts.slice(1)) {
    if (/^[A-Za-z]{2}$/.test(part)) return part.toUpperCase();
  }
  return null;
}
