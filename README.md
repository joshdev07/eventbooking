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

Start here: [docs/development.md](docs/development.md). Current status: [docs/milestones/M0.md](docs/milestones/M0.md).

No customer data in this repository, in issues, or in screenshots. Test data on `example.com` only.
