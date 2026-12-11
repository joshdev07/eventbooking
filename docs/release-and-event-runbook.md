# Release, rehearsal and event-day runbook (M5 to M7)

Checklists for the parts that happen on the real environment. Commands: [operations.md](operations.md).

## M5: release and feature freeze

Before invitations go out (about 11.01.2027):

- [ ] Production host in Germany set up, separate from staging (own server, own database, own `infra/.env`,
      own API keys and PINs). Staging data is never copied to production.
- [ ] Final look (colours, logo) applied: `theme:set --file theme.json`; event texts: `theme:set --event SLUG --file theme.json`; privacy URL and
      privacy version from the customer: `event:set --event SLUG --privacy-url ... --privacy-version ...`.
- [ ] Event days and capacity final (OPEN-1): `day:set ...`; companions setting final (OPEN-11).
- [ ] Web build for the production domain, `node infra/check-csp.mjs apps/app/dist` OK, deployed.
- [ ] `node infra/smoke-test.mjs https://<APP_DOMAIN>` → all checks pass.
- [ ] Well-known files carry the real Team ID and the Play App Signing + upload key fingerprints.
- [ ] Apps released in both stores (or released as soon as approved); App Store id set as
      `EXPO_PUBLIC_IOS_APP_ID` and store URLs set, web rebuilt (smart banner and store links appear).
- [ ] Backups running (cron) and one restore drill done on the production host.
- [ ] Uptime check on `https://<APP_DOMAIN>/v1/health`.
- [ ] Feature freeze: from here only fixes. The agency sets the freeze tag in git.

## Invitations

1. Import the landing page CSV: dry run first, check the reject list, then import.
2. `export:links` → send `links.csv` to the customer through the agreed secure channel (it contains the personal
   links; treat like passwords). Delete local copies afterwards.
3. Watch the first registrations: `event:show --event SLUG` (counts only).

## M6: dress rehearsal (T-56 to T-60)

- [ ] On staging: `npx tsx scripts/rehearsal.ts` (automated part, 11 checks).
- [ ] With the real door phones on venue Wi-Fi **and** mobile data: PIN login, scan 60 printed/phone tickets
      including duplicates, wrong day, cancelled; undo; manual admit by name; overview on a second device.
- [ ] Camera permission denied on one phone: explanation and "Find guest" work (T-38).
- [ ] Print the day list (team area → day list CSV) as the offline fallback.
- [ ] Rehearsal report: what was tested, results, issues.

## M7: event days

Before doors open (each day):
- [ ] `curl https://<APP_DOMAIN>/v1/health` ok; door phones charged, signed in to the team area, correct day
      selected (defaults to today).
- [ ] Day list printed (fallback if the network fails).
- [ ] On-call developer reachable; Johannes has the escalation number.

During the day:
- Mis-scan → "Undo" (with confirmation); guest without phone → "Find guest" → "Admit".
- Network down → printed day list, tick by hand, enter later with "Find guest" → "Admit".
- Lost door phone → rotate the PIN: `staff:pin --event SLUG` (ends all sessions), sign in again on the other phones.

After each day:
- [ ] `export:registrations --event SLUG --out registrations-<day>.csv` and hand it to Johannes.

## After the event

- [ ] Final CSV handed over (registrations and check-ins).
- [ ] `retention:due` shows the deletion date (default 30 days after the last day, OPEN-10).
- [ ] On that date: `purge --event SLUG --confirm SLUG`; record the counts it prints.
- [ ] Backups containing the event expire after `BACKUP_KEEP_DAYS` (14 days); note the date in the handover.
- [ ] Short post-mortem.
