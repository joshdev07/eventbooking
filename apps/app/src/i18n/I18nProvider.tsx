import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { DEFAULT_LOCALE, LOCALES, type Locale } from '@event-pass/schema/constants';
import { getPref, setPref } from '@/lib/prefs';
import { detectDeviceLocale } from './detect';
import { strings, type StringKey } from './strings';

/**
 * Language choice:
 *   1. the language the user picked in Settings (stored on the device), else
 *   2. the device region: Europe -> German, elsewhere -> English.
 * "automatic" in Settings clears the stored choice and goes back to rule 2.
 */
export type LanguagePreference = Locale | 'auto';

interface I18n {
  locale: Locale;
  preference: LanguagePreference;
  setPreference: (pref: LanguagePreference) => void;
  t: (key: StringKey, vars?: Record<string, string | number>) => string;
  /** Event-specific override text from theme.texts, if set. */
  overrides: Partial<Record<Locale, Record<string, string>>>;
  setOverrides: (o: Partial<Record<Locale, Record<string, string>>>) => void;
}

const PREF_KEY = 'language';
const I18nContext = createContext<I18n | null>(null);

function isLocale(v: string | null): v is Locale {
  return !!v && (LOCALES as readonly string[]).includes(v);
}

export function I18nProvider({ children }: { children: ReactNode }) {
  // The static web build is rendered with the default; the device language is applied on mount.
  const [locale, setLocale] = useState<Locale>(DEFAULT_LOCALE);
  const [preference, setPref_] = useState<LanguagePreference>('auto');
  const [overrides, setOverrides] = useState<I18n['overrides']>({});

  useEffect(() => {
    let cancelled = false;
    getPref(PREF_KEY)
      .catch(() => null)
      .then((saved) => {
        if (cancelled) return;
        if (isLocale(saved)) {
          setPref_(saved);
          setLocale(saved);
        } else {
          setLocale(detectDeviceLocale());
        }
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (typeof document !== 'undefined') document.documentElement.lang = locale;
  }, [locale]);

  const setPreference = useCallback((pref: LanguagePreference) => {
    setPref_(pref);
    setLocale(pref === 'auto' ? detectDeviceLocale() : pref);
    void setPref(PREF_KEY, pref === 'auto' ? null : pref).catch(() => undefined);
  }, []);

  const t = useCallback(
    (key: StringKey, vars?: Record<string, string | number>) => {
      let text: string = overrides[locale]?.[key] ?? strings[locale][key] ?? strings.de[key] ?? key;
      if (vars) for (const [k, v] of Object.entries(vars)) text = text.replaceAll(`{${k}}`, String(v));
      return text;
    },
    [locale, overrides],
  );

  const value = useMemo(
    () => ({ locale, preference, setPreference, t, overrides, setOverrides }),
    [locale, preference, setPreference, t, overrides],
  );
  return <I18nContext.Provider value={value}>{children}</I18nContext.Provider>;
}

export function useI18n(): I18n {
  const ctx = useContext(I18nContext);
  if (!ctx) throw new Error('useI18n must be used inside I18nProvider');
  return ctx;
}
