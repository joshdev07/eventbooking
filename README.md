# event-pass

Event pass for invitation-only events: personal invitation link, registration with daily
capacity, QR ticket, PIN-protected door scanning with a live overview, CSV in/out, and a
REST API for later CRM adapters. One Expo codebase for browser, iOS and Android.

| Path | What |
|---|---|
| `apps/api` | Fastify + PostgreSQL REST API v1, migrations, operations CLI |
| `apps/app` | Expo (React Native) + Expo Router app: web, iOS, Android |
| `packages/schema` | Shared constants, zod schemas, **OpenAPI 3.1 (source of truth)** |
| `infra` | Docker Compose, Caddy (TLS), backups |
| `docs` | Milestone notes, setup, decisions, operations |

Start here: [docs/development.md](docs/development.md) (local dev database: `docker compose -f infra/docker-compose.dev.yml up -d`).

| Topic | Document |
|---|---|
| Milestone notes | [M0](docs/milestones/M0.md), [M1](docs/milestones/M1.md), [M2](docs/milestones/M2.md), [M4](docs/milestones/M4.md) |
| Deploy, CLI, backups, restore drill, rehearsal | [docs/operations.md](docs/operations.md) |
| Release, dress rehearsal, event days (M5 to M7) | [docs/release-and-event-runbook.md](docs/release-and-event-runbook.md) |
| Store listing, privacy label, EAS builds (M3) | [docs/store-listing-and-privacy.md](docs/store-listing-and-privacy.md) |
| Web fallback and app hints | [docs/web-fallback.md](docs/web-fallback.md) |
| Decisions and open questions | [docs/decisions.md](docs/decisions.md) |

No customer data in this repository, in issues, or in screenshots. Test data on `example.com` only.
