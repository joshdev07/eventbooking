import { describe, expect, it } from 'vitest';
import { defaultLocaleFor, regionFromLanguageTag } from './locale.js';

describe('defaultLocaleFor', () => {
  it('uses German for European regions', () => {
    for (const regionCode of ['DE', 'AT', 'CH', 'FR', 'GB', 'PL', 'ES', 'se']) {
      expect(defaultLocaleFor({ regionCode })).toBe('de');
    }
  });

  it('uses English outside Europe', () => {
    for (const regionCode of ['US', 'IN', 'CN', 'BR', 'AU', 'AE', 'TR']) {
      expect(defaultLocaleFor({ regionCode })).toBe('en');
    }
  });

  it('region code wins over timezone', () => {
    expect(defaultLocaleFor({ regionCode: 'US', timeZone: 'Europe/Berlin' })).toBe('en');
    expect(defaultLocaleFor({ regionCode: 'DE', timeZone: 'America/New_York' })).toBe('de');
  });

  it('falls back to the timezone when there is no region', () => {
    expect(defaultLocaleFor({ timeZone: 'Europe/Berlin' })).toBe('de');
    expect(defaultLocaleFor({ timeZone: 'Atlantic/Canary' })).toBe('de');
    expect(defaultLocaleFor({ timeZone: 'Asia/Kolkata' })).toBe('en');
    expect(defaultLocaleFor({})).toBe('en');
  });
});

describe('regionFromLanguageTag', () => {
  it('reads the region subtag', () => {
    expect(regionFromLanguageTag('en-GB')).toBe('GB');
    expect(regionFromLanguageTag('de_AT')).toBe('AT');
    expect(regionFromLanguageTag('zh-Hant-TW')).toBe('TW');
    expect(regionFromLanguageTag('de')).toBeNull();
    expect(regionFromLanguageTag(undefined)).toBeNull();
  });
});
