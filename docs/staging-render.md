# Staging: Supabase + Render (API) + Vercel (web)

Staging runs on our own accounts. The client's Supabase is used only for production.

| Part | Where | Defined in |
|---|---|---|
| Database | Our Supabase project, Frankfurt | migrations run from a local machine |
| API | Render web service (Docker, Frankfurt, free) | `render.yaml` |
| Web app | Vercel, proxies `/v1/*` to the API | `vercel.json` |

The browser only talks to the Vercel address; Vercel forwards API calls to Render. So the CSP
(`connect-src 'self'`) and invite links work as in production.

Fixed addresses (change both files if a name is taken):
- Web: `https://event-pass-staging.vercel.app` (`vercel.json` build command, `render.yaml` APP_ORIGIN and CORS_ORIGINS)
- API: `https://event-pass-staging-api.onrender.com` (`vercel.json` rewrites)

The free API sleeps after 15 minutes without traffic; the first request then takes about a minute.

## 1. Supabase

1. Create a project, region **Frankfurt (eu-central-1)**.
2. Connect > copy the **Session pooler** URI. Database settings > SSL > download the CA certificate (save it outside the repo).
3. Create `.env.staging` in the repo root (git ignores it):
   ```
   DATABASE_URL=<session pooler URI>
   DATABASE_SSL_CA=<path to the CA certificate>
   ```
4. Run the migrations:
   ```powershell
   cd apps/api; npx tsx --env-file=../../.env.staging src/migrate.ts
   ```

## 2. Render (API)

1. New > **Blueprint**, connect the GitHub repo, branch `main`.
2. Enter `DATABASE_URL` (same URI), `ADMIN_EMAIL`, `ADMIN_INITIAL_PASSWORD` (at least 12 characters, from the password manager).
3. `DATABASE_SSL_CA`: paste the whole CA certificate text (from `-----BEGIN CERTIFICATE-----` to `-----END CERTIFICATE-----`). Line breaks may be lost; the API restores them.
4. Check the service URL is `event-pass-staging-api.onrender.com` and `/v1/health` answers.

## 3. Vercel (web)

1. Add New > **Project**, import the GitHub repo.
2. Project name **event-pass-staging**, Root Directory: repo root (leave empty). Framework: Other. Build settings come from `vercel.json`.
3. Settings > General > Node.js version **22.x**.
4. Deploy. Check the production URL is `event-pass-staging.vercel.app`.

Use only the production address: preview deployments have other addresses, which the API does not accept.

## 4. Event data

1. Sign in at `https://event-pass-staging.vercel.app/admin` with the first admin; change the password; create the event and days.
2. Apply the look, the same for every screen and event (the theme file stays outside git):
   ```powershell
   cd apps/api; npx tsx --env-file=../../.env.staging src/cli/index.ts theme:set --file ../../event-theme.local.json
   ```

## 5. Check

- `https://event-pass-staging.vercel.app/v1/health` returns OK (through the proxy).
- Home page, an invitation link, `/staff` and `/admin` open; the browser console shows no CSP errors.

Every merge into `main` deploys both. Migrations do not run on deploy: run step 1.4 again when a new migration is added.

## 6. Android preview APK (for the client)

Built in the cloud with EAS (`preview` profile in `apps/app/eas.json`): an APK that talks to the staging
API and opens `https://event-pass-staging.vercel.app/i/…`, `/code` and `/staff` links directly in the
app (Android App Links). EAS project: `extra.eas.projectId` in `app.config.ts`.

1. `apps/app/credentials.json` (git-ignored, holds passwords) points EAS to our staging signing key in the
   folder `eventpass-signing` next to the repo (`credentialsSource: local`). Same key as for local builds,
   so the fingerprint on Render (`ANDROID_SHA256_FINGERPRINTS`) stays valid.
2. Build (in `apps/app`, logged in with `npx eas-cli login`):
   `npx eas-cli build --platform android --profile preview --non-interactive`
   EAS compiles the shared schema package after install (`eas-build-post-install`). The build page
   shows the APK download link and QR code to share.
3. Install the APK; if an older one was installed before the fingerprint was on Render, uninstall first.

Local builds without EAS also work (`npm run android:apk:staging`, needs the Android SDK, a newer
CMake/ninja on Windows and enough memory); see `scripts/build-android-staging.sh`.
