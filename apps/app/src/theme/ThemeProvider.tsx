import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { ActivityIndicator, Platform, View, type ViewStyle } from 'react-native';
import { apiFetch } from '@/api/client';
import { getPref, setPref } from '@/lib/prefs';

/**
 * Theme tokens (6.1). Components never hard-code colours; they read these tokens.
 * The app-wide look delivers five colours (D16); everything else (page background, soft tints,
 * header gradient, text on coloured surfaces) is derived from them, so a new palette
 * restyles the whole app. The placeholders below are used until the customer's colours arrive.
 */
export interface ThemeColors {
  primary: string;
  accent: string;
  text: string;
  surface: string;
  line: string;
}

export interface ThemeTokens {
  colors: ThemeColors & {
    onPrimary: string;
    onAccent: string;
    background: string;
    card: string;
    muted: string;
    primarySoft: string;
    accentSoft: string;
    heroFrom: string;
    heroTo: string;
    onHero: string;
    ok: string;
    okSoft: string;
    warning: string;
    warningSoft: string;
    danger: string;
    dangerSoft: string;
  };
  logoUrl?: string;
  space: (n: number) => number;
  radius: { sm: number; md: number; lg: number; pill: number };
  font: { small: number; body: number; title: number; heading: number; display: number };
  shadow: ViewStyle;
  minTouch: number;
}

const PLACEHOLDER: ThemeColors = {
  primary: '#3730A3',
  accent: '#E11D48',
  text: '#111827',
  surface: '#FFFFFF',
  line: '#E5E7EB',
};

function parse(hex: string): [number, number, number] | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return null;
  const n = parseInt(m[1]!, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function toHex([r, g, b]: [number, number, number]): string {
  return `#${[r, g, b].map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, '0')).join('')}`;
}

/** Mix two colours: t = 0 gives a, t = 1 gives b. */
export function mix(a: string, b: string, t: number): string {
  const ca = parse(a);
  const cb = parse(b);
  if (!ca || !cb) return a;
  return toHex([ca[0] + (cb[0] - ca[0]) * t, ca[1] + (cb[1] - ca[1]) * t, ca[2] + (cb[2] - ca[2]) * t]);
}

function luminance(hex: string): number {
  const c = parse(hex);
  if (!c) return 0;
  const [r, g, b] = c.map((v) => {
    const s = v / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

/** Black or white text, whichever reads better on the given background (contrast, 4.10). */
export function readableOn(hex: string): string {
  return luminance(hex) > 0.4 ? '#000000' : '#FFFFFF';
}

export function buildTheme(colors?: Partial<ThemeColors>, logoUrl?: string): ThemeTokens {
  const c = { ...PLACEHOLDER, ...colors };
  const heroFrom = mix(c.primary, '#000000', 0.15);
  const heroTo = mix(c.primary, c.accent, 0.55);
  return {
    colors: {
      ...c,
      onPrimary: readableOn(c.primary),
      onAccent: readableOn(c.accent),
      background: mix(c.surface, c.primary, 0.04),
      card: c.surface,
      muted: mix(c.text, c.surface, 0.42),
      primarySoft: mix(c.surface, c.primary, 0.1),
      accentSoft: mix(c.surface, c.accent, 0.1),
      heroFrom,
      heroTo,
      onHero: readableOn(mix(heroFrom, heroTo, 0.5)),
      // Status colours are fixed (door green/red must never depend on the event palette) and
      // are always paired with words, never colour alone.
      ok: '#15803D',
      okSoft: '#DCFCE7',
      warning: '#B45309',
      warningSoft: '#FEF3C7',
      danger: '#B91C1C',
      dangerSoft: '#FEE2E2',
    },
    logoUrl,
    space: (n) => n * 8,
    radius: { sm: 8, md: 14, lg: 22, pill: 999 },
    font: { small: 13, body: 16, title: 18, heading: 24, display: 30 },
    shadow: Platform.select<ViewStyle>({
      web: { boxShadow: '0 1px 2px rgba(17,24,39,0.06), 0 8px 24px rgba(17,24,39,0.06)' } as ViewStyle,
      default: { shadowColor: '#111827', shadowOpacity: 0.08, shadowRadius: 16, shadowOffset: { width: 0, height: 6 }, elevation: 3 },
    })!,
    minTouch: 48, // >= 44 px (4.10)
  };
}

interface ThemeCtx {
  theme: ThemeTokens;
}

const ThemeContext = createContext<ThemeCtx | null>(null);

interface AppLook {
  colors?: Partial<ThemeColors>;
  logo_url?: string;
}

const LOOK_PREF = 'app_look';
/** First start without a saved look: wait this long for the API before showing the built-in look. */
const FIRST_LOOK_WAIT_MS = 12_000;

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<ThemeTokens>(() => buildTheme());
  // Nothing is drawn until the look is known (saved on this device, or loaded), so a first start never
  // shows the built-in placeholder look and then switches (the API may need a while to wake up).
  const [ready, setReady] = useState(false);

  // One look for the whole app, guest, door team and admin screens alike (decision D16), whatever
  // event a screen shows: last known look from the device first (no flash of placeholder colours),
  // then the current one from the API.
  useEffect(() => {
    let active = true;
    const apply = (look: AppLook | null | undefined) => {
      if (active && look) setTheme(buildTheme(look.colors, look.logo_url));
    };
    const show = () => {
      if (active) setReady(true);
    };
    const fallback = setTimeout(show, FIRST_LOOK_WAIT_MS);
    void (async () => {
      try {
        const cached = await getPref(LOOK_PREF);
        if (cached) {
          apply(JSON.parse(cached) as AppLook);
          show();
        }
      } catch {
        // ignore a broken cache entry
      }
      try {
        const r = await apiFetch<{ theme: AppLook }>('/v1/public/theme');
        const look: AppLook = { colors: r.theme.colors, logo_url: r.theme.logo_url };
        apply(look);
        show();
        await setPref(LOOK_PREF, JSON.stringify(look));
      } catch {
        // offline or API down: keep the cached or placeholder look
        show();
      }
    })();
    return () => {
      active = false;
      clearTimeout(fallback);
    };
  }, []);
  const value = useMemo<ThemeCtx>(() => ({ theme }), [theme]);
  return (
    <ThemeContext.Provider value={value}>
      {ready ? children : (
        <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: '#FFFFFF' }}>
          <ActivityIndicator color="#6B7280" />
        </View>
      )}
    </ThemeContext.Provider>
  );
}

export function useTheme(): ThemeCtx {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
