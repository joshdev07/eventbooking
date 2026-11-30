# Plan: store accounts, signing and test devices (M0 deliverable)

All accounts are company-owned and created by the agency (briefing 5, OPEN-7). The developer gets
team roles only. No account under a personal Apple/Google ID. Secrets only in the password manager.

## What we need from you, in order of lead time

| # | Item | Owner | Needed by | Why |
|---|---|---|---|---|
| 1 | **D-U-N-S number** for the organisation | Agency | now | Apple and Google organisation accounts need it; can take days to weeks |
| 2 | **Apple Developer Program** (organisation), add developer as *App Manager* (Certificates, Identifiers & Profiles access) | Agency | start of M3, ideally now | Bundle id, signing, TestFlight, Team ID for the AASA file |
| 3 | **Google Play Console** (organisation), developer with release permissions for the app | Agency | start of M3, ideally now | Internal testing track, Play App Signing fingerprint for assetlinks.json |
| 4 | **Expo / EAS organisation**, developer as *Developer* | Agency | M3 | EAS Build and Submit, OTA updates |
| 5 | **App domain** + DNS access (A/AAAA record to the server) (OPEN-2) | Agency | end of M0 | TLS, Universal Links / App Links, invite links |
| 6 | **Bundle id / package name** pattern, e.g. `<reverse-domain>.eventpass` (OPEN-2) | Agency | end of M0 | Cannot be changed after the first store upload |
| 7 | **Hosting account** in Germany + restricted deploy user for staging (OPEN-6) | Agency | M0 | Staging environment |
| 8 | **Password manager** shared vault | Agency | M0 | API keys, PINs, signing credentials, backup key |
| 9 | Store listing content: description, screenshots, privacy policy URL, support URL | Agency/customer | mid M3 | Store review |

The store submission target is 15.12.2026. Items 1 to 3 are the critical path. If they are not ready by
early December, the browser version carries the invitations and the apps follow.

## Signing

- **iOS**: EAS-managed credentials in the company Apple team. Team ID goes into `IOS_TEAM_ID`.
- **Android**: Play App Signing (Google holds the app signing key). EAS holds the upload key.
  `ANDROID_SHA256_FINGERPRINTS` = Play App Signing key fingerprint **and** the upload key fingerprint (internal test builds).
- Check after each change: `GET https://<APP_DOMAIN>/.well-known/assetlinks.json` and
  `adb shell pm get-app-links <package>` (T-41). For iOS, Apple's CDN fetches the AASA file within about a day,
  so it goes live early (done in M0 with placeholders).

## Test devices (M3/M4)

| Device | OS | Used for |
|---|---|---|
| iPhone, current iOS | iOS 26 | Universal Links, Safari, Apple Mail, Gmail, Outlook, LinkedIn in-app browsers, camera scan |
| iPhone, one major version older | iOS 18 | Compatibility |
| Android, Pixel class | Android 16 | App Links verification, Chrome, Gmail, Outlook, LinkedIn |
| Android, Samsung mid-range | Android 14/15 | Samsung Internet, mid-range performance, door scanner device |
| Desktop | Windows + macOS | Chrome, Edge, Firefox, Safari (T-49) |

Door devices for the event (M6) should be the phones the door team will actually use. At least two, charged, with mobile data **and** venue Wi-Fi tested.
