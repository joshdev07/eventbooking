import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from 'react';

/**
 * Theme tokens (6.1). Components never hard-code colours; they read these tokens.
 * The real values come from the event record (theme.colors); these neutral placeholders
 * are used until the event is loaded and while the customer's colours are pending.
 */
export interface ThemeColors {
  primary: string;
  accent: string;
  text: string;
  surface: string;
  line: string;
}

export interface ThemeTokens {
  colors: ThemeColors & { onPrimary: string; muted: string; ok: string; danger: string };
  logoUrl?: string;
  space: (n: number) => number;
  radius: number;
  font: { body: number; small: number; heading: number; display: number };
  minTouch: number;
}

const PLACEHOLDER: ThemeColors = {
  primary: '#1F2937',
  accent: '#2563EB',
  text: '#111827',
  surface: '#FFFFFF',
  line: '#D1D5DB',
};

/** Pick black or white text for readable contrast on a background colour. */
export function readableOn(hex: string): string {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex);
  if (!m) return '#FFFFFF';
  const n = parseInt(m[1]!, 16);
  const [r, g, b] = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  }) as [number, number, number];
  const luminance = 0.2126 * r + 0.7152 * g + 0.0722 * b;
  return luminance > 0.4 ? '#000000' : '#FFFFFF';
}

export function buildTheme(colors?: Partial<ThemeColors>, logoUrl?: string): ThemeTokens {
  const c = { ...PLACEHOLDER, ...colors };
  return {
    colors: {
      ...c,
      onPrimary: readableOn(c.primary),
      muted: '#6B7280',
      // Status colours are fixed for the door (green/red) and always paired with text.
      ok: '#15803D',
      danger: '#B91C1C',
    },
    logoUrl,
    space: (n) => n * 8,
    radius: 8,
    font: { body: 16, small: 14, heading: 24, display: 32 },
    minTouch: 48, // >= 44 px (4.10)
  };
}

interface ThemeCtx {
  theme: ThemeTokens;
  setEventTheme: (colors?: Partial<ThemeColors>, logoUrl?: string) => void;
}

const ThemeContext = createContext<ThemeCtx | null>(null);

export function ThemeProvider({ children }: { children: ReactNode }) {
  const [theme, setTheme] = useState<ThemeTokens>(() => buildTheme());
  // Stable identity: screens use it in effect dependencies.
  const setEventTheme = useCallback((colors?: Partial<ThemeColors>, logoUrl?: string) => setTheme(buildTheme(colors, logoUrl)), []);
  const value = useMemo<ThemeCtx>(() => ({ theme, setEventTheme }), [theme, setEventTheme]);
  return <ThemeContext.Provider value={value}>{children}</ThemeContext.Provider>;
}

export function useTheme(): ThemeCtx {
  const ctx = useContext(ThemeContext);
  if (!ctx) throw new Error('useTheme must be used inside ThemeProvider');
  return ctx;
}
