# Staging on Render + our Supabase

Staging runs on our own accounts. The client's Supabase is used only for production.

| Part | Where | Defined in |
|---|---|---|
| API | Render web service (Docker, Frankfurt, free) | `render.yaml` |
| Web app | Render static site, proxies `/v1/*` to the API | `render.yaml` |
| Database | Our Supabase project in Frankfurt | migrations from a local machine |

The free API sleeps after 15 minutes without traffic; the first request then takes about a minute.

## 1. Database (Supabase)

1. Create a Supabase project, region **Frankfurt (eu-central-1)**.
2. Copy the **Session pooler** URI (Connect) and download the CA certificate (Database settings > SSL).
3. Create `.env.staging` in the repo root (git ignores it):
   ```
   DATABASE_URL=<session pooler URI>
   DATABASE_SSL_CA=C:\secure\supabase-staging-ca.crt
   ```
4. Run the migrations:
   ```powershell
   cd apps/api; npx tsx --env-file=../../.env.staging src/migrate.ts
   ```

## 2. Render

1. Render dashboard > **New > Blueprint**, connect the GitHub repo, branch `main`.
2. Enter the values Render asks for: `DATABASE_URL` (same URI), `ADMIN_EMAIL`, `ADMIN_INITIAL_PASSWORD` (long, random, from the password manager).
3. API service > Environment > **Secret Files**: add `supabase-ca.crt` with the CA certificate content.
4. Check the two service URLs. If Render added a suffix (name taken), change the URLs in `render.yaml` and push.

Every push to `main` deploys both services. Migrations are not run on deploy (not available on the free plan): run step 1.4 again when a new migration is added.

## 3. Event data

1. Sign in at `https://<web>/admin` with the first admin; change the password; create the event and days.
2. Apply the event look (the theme file stays outside git):
   ```powershell
   cd apps/api; npx tsx --env-file=../../.env.staging src/cli/index.ts theme:set --event <slug> --file ../../event-theme.local.json
   ```

## 4. Check

- `https://<web>/v1/health` returns OK (through the proxy).
- Home page, an invitation link, `/staff` and `/admin` open; the browser console shows no CSP errors.
