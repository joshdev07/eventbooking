/**
 * Web fallback helpers (briefing 4.8): open the native app from the mobile web page, or send
 * the guest to the store. Pure functions so they can be unit-checked without a browser.
 */

export type MobileOs = 'ios' | 'android' | null;

/** Mobile OS from the user agent. iPadOS 13+ reports as Mac but has touch: counted as iOS. */
export function detectMobileOs(userAgent: string, maxTouchPoints = 0): MobileOs {
  if (/android/i.test(userAgent)) return 'android';
  if (/iphone|ipad|ipod/i.test(userAgent)) return 'ios';
  if (/macintosh/i.test(userAgent) && maxTouchPoints > 1) return 'ios';
  return null;
}

/** In-app browsers of mail and social apps often do not hand links to the OS (briefing 4.8). */
export function isInAppBrowser(userAgent: string): boolean {
  return /FBAN|FBAV|Instagram|LinkedInApp|Line\/|GSA\/|; wv\)|Outlook|MicroMessenger/i.test(userAgent);
}

export interface AppLinkConfig {
  scheme: string;
  androidPackage: string;
  iosStoreUrl?: string;
  androidStoreUrl?: string;
}

/** Path inside the app, e.g. "/i/TOKEN" -> "eventpass://i/TOKEN". */
export function customSchemeUrl(cfg: AppLinkConfig, path: string): string {
  return `${cfg.scheme}://${path.replace(/^\//, '')}`;
}

/**
 * Android: an intent:// URL opens the app if installed, otherwise Chrome goes to the fallback URL
 * (the Play Store listing, if known). Avoids the "page cannot be opened" error of a bare custom scheme.
 */
export function androidIntentUrl(cfg: AppLinkConfig, path: string): string {
  const fallback = cfg.androidStoreUrl ? `;S.browser_fallback_url=${encodeURIComponent(cfg.androidStoreUrl)}` : '';
  return `intent://${path.replace(/^\//, '')}#Intent;scheme=${cfg.scheme};package=${cfg.androidPackage}${fallback};end`;
}

export function storeUrlFor(cfg: AppLinkConfig, os: MobileOs): string | undefined {
  if (os === 'ios') return cfg.iosStoreUrl || undefined;
  if (os === 'android') return cfg.androidStoreUrl || undefined;
  return undefined;
}
