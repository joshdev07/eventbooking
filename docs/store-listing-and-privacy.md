# Store listing and privacy declarations (drafts, M3)

Drafts for the agency to complete (briefing 5, 8.8). App name stays neutral (OPEN-3); the customer name never
appears in store texts, bundle ids or screenshots of public listings. Customer content (descriptions,
screenshots with the event look, support URL, privacy policy URL) is supplied by the agency.

## Builds (EAS)

`apps/app/eas.json` has two profiles. Replace `APP_DOMAIN_PLACEHOLDER` once OPEN-2 is decided, and set
`IOS_BUNDLE_ID` / `ANDROID_PACKAGE` as EAS environment variables (not in the repo).

| Profile | Purpose | Distribution |
|---|---|---|
| `preview` | TestFlight / Play internal testing against staging | internal |
| `production` | Store release | store, build number auto-increment |

```sh
cd apps/app
npx eas-cli@latest build --profile preview --platform all
npx eas-cli@latest submit --profile production --platform ios     # after a production build
```

Before the first build, check the generated native config without writing native folders:
`npx expo config --type introspect` (app links `autoVerify`, associated domains, permissions).

## Listing texts (draft, EN / DE)

**Subtitle (iOS, max 30):** Your event ticket / Ihr Event-Ticket

**Short description (Play, max 80):**
EN: Register for your invited event, keep your ticket at hand, check in fast.
DE: Für Ihre Einladung anmelden, Ticket griffbereit, schnell einchecken.

**Description (draft):**
EN: Event Pass is the companion app for invitation-only events. Open your personal invitation link or enter
your access code, choose your day and confirm your registration. Your QR ticket appears in the app as soon as
the organiser releases it and stays available even without internet. Event staff use a PIN-protected team area
to check guests in at the entrance. No account, no password, no advertising, no tracking.
DE: Event Pass ist die Begleit-App für Veranstaltungen mit persönlicher Einladung. Öffnen Sie Ihren
Einladungslink oder geben Sie Ihren Zugangscode ein, wählen Sie Ihren Tag und bestätigen Sie die Anmeldung.
Ihr QR-Ticket erscheint in der App, sobald der Veranstalter es freigibt, und ist auch ohne Internet verfügbar.
Das Veranstaltungsteam lässt Gäste über einen PIN-geschützten Team-Bereich ein. Kein Konto, kein Passwort,
keine Werbung, kein Tracking.

**Keywords (iOS):** event, ticket, invitation, check-in, registration, QR
**Category:** Business (alternative: Lifestyle)
**Age rating:** 4+ / Everyone (no user-generated content, no purchases)

**App Review notes (iOS, Guideline 4.2 "minimum functionality"):** the app is not a web wrapper. Native
features: camera QR scanner (team area), secure storage of the invitation (Keychain), offline ticket, native
navigation, universal links. Provide the reviewer with a test invitation code and a test team PIN on staging
(from the password manager, never in this repo).

## Apple privacy "nutrition label" (draft)

Facts from the data model (briefing 4.2) and the app code. Data is used only for the event (App Functionality),
never for tracking, never for advertising, not linked to other apps.

| Data type | Collected | Linked to the user | Purpose | Notes |
|---|---|---|---|---|
| Name | yes | yes | App Functionality | Prefilled from the invitation, editable |
| Email address | yes | yes | App Functionality | From the invitation, not editable in the app |
| Other contact info / job title, company ("Other User Content" / "Other Data") | yes | yes | App Functionality | Lead data for the organiser |
| Precise / coarse location | no | | | Language uses the device region setting, not location |
| Photos or videos | no | | | Camera image is only analysed for QR codes in the team area, not stored or sent |
| Identifiers, usage data, diagnostics | no | | | No analytics or crash SDK (briefing 2.2) |

**Tracking:** No. No App Tracking Transparency prompt needed.

## Google Play Data safety (draft)

- Data collected: **Personal info** (name, email address, other info: company, job title), purpose **App
  functionality**, not shared with third parties (processor relationship: the organiser receives the data as
  controller via CSV), not optional for registration.
- Data encrypted in transit: **yes** (HTTPS only).
- Users can request deletion: **yes** (via the organiser; deletion routine per guest and per event, briefing 8.5/8.6).
- No location, no photos/videos stored, no app activity, no device IDs, no crash logs.
- Permissions: INTERNET, CAMERA (team area scanner only), VIBRATE. Storage, overlay and microphone permissions are
  explicitly removed in `app.config.ts`.

## Still needed from the agency / customer

Store accounts (OPEN-7), bundle id / package (OPEN-2), app icon and screenshots in final design, privacy policy
URL and support URL, final listing texts approval, App Store id for the web smart banner after the first release.
