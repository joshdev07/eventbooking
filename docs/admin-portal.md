# Admin portal (web only)

A browser page for the organiser team that replaces day-to-day CLI work. It lives in the web app
at **`/admin`** (for example `https://<APP_DOMAIN>/admin`). It is not linked from any guest or
team page, is marked `noindex`, and the native apps redirect `/admin` to the start screen.

## Sign-in (email + password)

- **First admin:** set `ADMIN_EMAIL` and `ADMIN_INITIAL_PASSWORD` (at least 12 characters, from the
  password manager) in the API environment. When the API starts and no admin exists yet, it creates
  this admin. There is no built-in default password in the code.
- **First sign-in:** the portal asks for a new own password before anything else (the API refuses
  all admin calls with `password_change_required` until then).
- **Change password:** Settings → Change password. Changing it signs out the admin's other devices.
- **More admins / forgotten password / locked out** (technical team):
  ```powershell
  npm run cli -- admin:create --email name@example.com
  npm run cli -- admin:reset-password --email name@example.com
  ```
  Both print a temporary password once; it must be changed at the next sign-in.

### Session rules

| Rule | Value |
|---|---|
| Signed out after no activity | 60 minutes (server and browser tab both enforce it) |
| Signed out at the latest | 12 hours after sign-in |
| Wrong passwords | 5 in a row lock the account for 15 minutes (the right one is refused too) |
| Sign-in attempts per IP | 10 per minute |
| Where the session is kept | Browser tab only (sessionStorage); closing the tab signs out |

Settings → **Signed-in devices** lists the admin's sessions (browser and system, sign-in time,
last activity) with "Sign out" per device and "Sign out all other devices".

A signed-in admin can do everything in the admin API **except deleting data** (purge stays CLI
only). Every action is in the audit log as `actor_type = admin`. API keys (`ek_live_...`) keep
working for adapters and scripts.

## What it does

| Page / tab | Instead of CLI | Notes |
|---|---|---|
| Events | – | All events; "Create event". |
| New event | `event:create`, `day:set` | Name, link name (slug), location, privacy link and version, companions, days with places and door times. Registration starts closed unless ticked. Deletion date is set to 30 days after the last day. |
| Overview | `registration:open/close`, `qr:release/unrelease`, `day:set` | Live counts per day (15 s refresh), change places / label / close one day, add a day. Every change asks for confirmation. At the end: "Delete event…" (window with a summary; type `confirm delete <event name>` to enable the button; D17). |
| Guests | – | A–Z list, search, filters by day and status, "Copy link" for a guest who lost the email (audited). |
| Import guests | `guests:import` | Choose CSV (any column names, e.g. a CRM export) → match the columns to email, first name, last name, company, companions (more fields optional; a suggestion is preselected, the last choice is remembered per event) → check (dry run) with a plain report → Import. Re-import at any time: matched by email, links and bookings stay. |
| Export | `export:registrations`, `export:links` | Separator `;` (German Excel) or `,` (English Excel). |
| Door team PIN | `staff:pin` | Create or change; changing signs out all door devices. PIN shown once. |
| Settings | – | Own password, signed-in devices. |

Still CLI only (rare, technical or destructive): theme, API keys, `retention:due`, purge (personal data only), `seed:demo`.

## API used by the portal

Sign-in: `/v1/admin/auth/login`, `logout`, `session`, `password`, `sessions`, `sessions/end-others`,
`sessions/{id}`. Data: `GET /v1/admin/events`, `GET /v1/admin/events/{id}`, `guest-list`,
`guests/{guest_id}/link`, plus the existing create/PATCH event, PUT day, import, export and
staff-access endpoints. See `packages/schema/openapi/openapi.yaml`.
