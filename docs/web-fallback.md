# Web fallback and app hints (briefing 4.8)

The web version is complete on its own: registration and ticket work in every browser, including the in-app
browsers of mail and social apps. The app is offered, never required.

## What the guest sees

| Where | Desktop | Mobile browser | Mail/social in-app browser | Native app |
|---|---|---|---|---|
| "Prefer the app?" card at the end of the invitation page | no (T-35) | yes | yes, with a hint to open the link in Safari/Chrome via the menu | no |
| "Open in the app" button | – | yes | yes | – |
| Store link (App Store / Google Play) | – | once the store URL is set | once set | – |
| Safari smart app banner | – | iOS Safari, once the App Store id is set | – | – |

## How "Open in the app" works

- **Android**: `intent://i/{token}#Intent;scheme=<APP_SCHEME>;package=<ANDROID_PACKAGE>;S.browser_fallback_url=<Play URL>;end`.
  Chrome opens the app if installed, otherwise the Play Store listing (or stays on the page if no store URL is set).
- **iOS**: `<APP_SCHEME>://i/{token}`. If the page is still visible 1.5 s later the app is not installed and the
  guest is sent to the App Store listing (if set).
- After a fresh store install the token is gone; the app asks for the access code once (4.4).

## Configuration (apps/app/.env, build time)

| Variable | Purpose |
|---|---|
| `EXPO_PUBLIC_APP_SCHEME` | Custom scheme, same as `APP_SCHEME` in the native config |
| `EXPO_PUBLIC_ANDROID_PACKAGE` | Same as `ANDROID_PACKAGE` (OPEN-2) |
| `EXPO_PUBLIC_IOS_STORE_URL`, `EXPO_PUBLIC_ANDROID_STORE_URL` | Store listings; the link appears only when set |
| `EXPO_PUBLIC_IOS_APP_ID` | Numeric App Store id for the `apple-itunes-app` meta tag; no banner while empty |

## Other web build details

- Every page has `<meta name="robots" content="noindex, nofollow">` (invitation and ticket pages are personal)
  and `<meta name="referrer" content="no-referrer">` (the token in the URL is never sent to other sites).
- Expo Router's built-in `/_sitemap` route list is replaced by the normal "page not found" page
  (`src/app/_sitemap.tsx`). The plugin option `sitemap: false` alone left it reachable in the client.
- Store badges: plain text links for now. The official badge artwork comes with the store listings (M3) and is
  self-hosted (no external requests, briefing 2.2).

## Checked

- Link builders and device detection: iPhone Safari, iPad in desktop mode, Android Chrome, Gmail WebView
  (Android), LinkedIn (iOS), desktop Chrome, all as expected.
- Browser: desktop shows no hint; Android phone view shows the card at the end of the page, below the form.
- Production build: meta tags present in the static HTML; `/_sitemap` shows "page not found".
- **Not yet checked on real devices** (needs the real domain, app builds and store listings): that the app actually
  opens from the button, and the smart banner. Part of T-46 (M4 matrix).
