/**
 * Operations CLI (briefing 4.7). There is no admin UI: event setup and operations run here.
 * Usage: npm run cli -- <command> [--options]     (npm run cli -- help)
 * Every action writes audit_log (actor_type 'system', actor_id 'cli').
 */
import { readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { randomBytes, randomInt } from 'node:crypto';
import { API_SCOPES, formatInviteCode, type ApiScope } from '@event-pass/schema/constants';
import { AppLook, Theme } from '@event-pass/schema';
import { createPool, withTransaction, type Db } from '../db.js';
import { writeAudit } from '../lib/audit.js';
import { csvSeparator, parseCsv } from '../lib/csv.js';
import { applyColumns, parseColumnMap, readCsvTable } from '../lib/importColumns.js';
import { uuidv7 } from '../lib/ids.js';
import { newApiKey, sha256Hex } from '../lib/tokens.js';
import { migrate } from '../migrate.js';
import { createEvent, requireEventBySlug, setStaffPin, updateEvent, upsertDay, type Actor } from '../services/events.js';
import { setAppLook } from '../services/appLook.js';
import { linksCsv, registrationsCsv } from '../services/exports.js';
import { importGuests } from '../services/guests.js';
import { purgeEvent, purgeGuest } from '../services/purge.js';
import { createAdminUser, resetAdminPassword } from '../services/adminAuth.js';

type Opts = Record<string, string | boolean | undefined>;
interface Command {
  usage: string;
  run: (db: Db, opts: Opts) => Promise<void>;
}

const ACTOR: Actor = { actorType: 'system', actorId: 'cli' };

function req(opts: Opts, name: string): string {
  const v = opts[name];
  if (typeof v !== 'string' || v.length === 0) throw new Error(`--${name} is required`);
  return v;
}

function optStr(opts: Opts, name: string): string | undefined {
  const v = opts[name];
  return typeof v === 'string' ? v : undefined;
}

function optNum(opts: Opts, name: string): number | undefined {
  const v = optStr(opts, name);
  if (v === undefined) return undefined;
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`--${name} must be a number`);
  return n;
}

const flag = (opts: Opts, name: string) => opts[name] === true || opts[name] === 'true';

async function writeOut(file: string | undefined, content: string): Promise<void> {
  if (!file) {
    process.stdout.write(content);
    return;
  }
  await writeFile(file, content, 'utf8');
  console.log(`written ${path.resolve(file)}`);
}

const FIRST = ['Anna', 'Ben', 'Clara', 'David', 'Eva', 'Felix', 'Greta', 'Hannes', 'Ida', 'Jonas', 'Lea', 'Max', 'Nina', 'Ole', 'Paula', 'Tim'];
const LAST = ['Muster', 'Beispiel', 'Probe', 'Test', 'Schmidt', 'Meyer', 'Fischer', 'Weber', 'Wagner', 'Becker', 'Hoffmann', 'Koch'];
const COMPANY = ['Beispiel GmbH', 'Muster AG', 'Probe & Co. KG', 'Demo Logistik GmbH', 'Test Systems SE', 'Sample Robotics GmbH'];
const TITLE = ['Head of Logistics', 'CTO', 'Engineer', 'Purchasing Manager', 'Plant Manager', 'Product Owner'];

const commands: Record<string, Command> = {
  migrate: {
    usage: 'migrate',
    run: async () => {
      await migrate(process.env.DATABASE_URL!);
    },
  },

  'event:create': {
    usage:
      'event:create --slug open-house-2027 --name "Open House 2027" [--location Hamburg] [--timezone Europe/Berlin] ' +
      '[--companions-max 0] [--privacy-url URL] [--privacy-version 2026-12-01] [--retention-delete-after YYYY-MM-DD]',
    run: async (db, o) => {
      const ev = await createEvent(db, {
        slug: req(o, 'slug'),
        name: req(o, 'name'),
        location_text: optStr(o, 'location'),
        timezone: optStr(o, 'timezone'),
        companions_max: optNum(o, 'companions-max'),
        privacy_url: optStr(o, 'privacy-url'),
        privacy_version: optStr(o, 'privacy-version'),
        retention_delete_after: optStr(o, 'retention-delete-after'),
      }, ACTOR);
      console.log(`created event ${ev.slug} (${ev.id})`);
    },
  },

  'event:set': {
    usage: 'event:set --event SLUG [--name ..] [--location ..] [--companions-max N] [--privacy-url URL] [--privacy-version V] [--retention-delete-after YYYY-MM-DD]',
    run: async (db, o) => {
      const ev = await requireEventBySlug(db, req(o, 'event'));
      const patch: Record<string, unknown> = {};
      if (optStr(o, 'name') !== undefined) patch.name = optStr(o, 'name');
      if (optStr(o, 'location') !== undefined) patch.location_text = optStr(o, 'location');
      if (optNum(o, 'companions-max') !== undefined) patch.companions_max = optNum(o, 'companions-max');
      if (optStr(o, 'privacy-url') !== undefined) patch.privacy_url = optStr(o, 'privacy-url');
      if (optStr(o, 'privacy-version') !== undefined) patch.privacy_version = optStr(o, 'privacy-version');
      if (optStr(o, 'retention-delete-after') !== undefined) patch.retention_delete_after = optStr(o, 'retention-delete-after');
      await updateEvent(db, ev.id, patch, ACTOR);
      console.log(`updated ${ev.slug}: ${Object.keys(patch).join(', ')}`);
    },
  },

  'event:show': {
    usage: 'event:show --event SLUG   (config and counts only, no personal data)',
    run: async (db, o) => {
      const ev = await requireEventBySlug(db, req(o, 'event'));
      const { rows: days } = await db.query(
        `SELECT to_char(d.day, 'YYYY-MM-DD') AS day, d.label, d.capacity, d.registration_closed,
                COALESCE((SELECT sum(party_size) FROM registrations r WHERE r.event_day_id = d.id AND r.status = 'confirmed'), 0)::int AS registered,
                COALESCE((SELECT sum(party_size) FROM checkins c WHERE c.event_day_id = d.id AND c.undone_at IS NULL), 0)::int AS checked_in
         FROM event_days d WHERE d.event_id = $1 ORDER BY d.day`, [ev.id]);
      const { rows: [g] } = await db.query<{ n: number }>(
        'SELECT count(*)::int AS n FROM guests WHERE event_id = $1 AND deleted_at IS NULL', [ev.id]);
      const { theme: _theme, ...config } = ev;
      console.log(JSON.stringify({ event: config, guests: g?.n ?? 0, days }, null, 2));
    },
  },

  'day:set': {
    usage: 'day:set --event SLUG --day YYYY-MM-DD [--capacity 200] [--label "Day 1"] [--closed true|false] [--doors-open 09:00] [--doors-close 18:00]',
    run: async (db, o) => {
      const ev = await requireEventBySlug(db, req(o, 'event'));
      const d = await upsertDay(db, ev.id, req(o, 'day'), {
        label: optStr(o, 'label'),
        capacity: optNum(o, 'capacity'),
        registration_closed: optStr(o, 'closed') === 'true',
        doors_open: optStr(o, 'doors-open'),
        doors_close: optStr(o, 'doors-close'),
      }, ACTOR);
      console.log(`day ${d.day} set for ${ev.slug} (capacity ${d.capacity}${d.registration_closed ? ', closed' : ''})`);
    },
  },

  'theme:set': {
    usage: 'theme:set --file theme.json [--event SLUG]   (without --event: colours and logo for every screen; with --event: that event\'s theme, used for its texts)',
    run: async (db, o) => {
      const raw: unknown = JSON.parse(await readFile(req(o, 'file'), 'utf8'));
      if (typeof o.event !== 'string') {
        await setAppLook(db, AppLook.parse(raw), ACTOR);
        console.log('app-wide look set (every screen)');
        return;
      }
      const ev = await requireEventBySlug(db, o.event);
      const theme = Theme.parse(raw);
      await updateEvent(db, ev.id, { theme }, ACTOR);
      console.log(`theme set for ${ev.slug}`);
    },
  },

  'qr:release': {
    usage: 'qr:release --event SLUG [--at 2027-02-10T09:00:00Z]   (default: now)',
    run: async (db, o) => {
      const ev = await requireEventBySlug(db, req(o, 'event'));
      const at = optStr(o, 'at') ? new Date(optStr(o, 'at')!) : new Date();
      if (Number.isNaN(at.getTime())) throw new Error('--at is not a valid timestamp');
      await updateEvent(db, ev.id, { qr_released_at: at.toISOString() }, ACTOR);
      console.log(`QR released for ${ev.slug} at ${at.toISOString()}`);
    },
  },

  'qr:unrelease': {
    usage: 'qr:unrelease --event SLUG',
    run: async (db, o) => {
      const ev = await requireEventBySlug(db, req(o, 'event'));
      await updateEvent(db, ev.id, { qr_released_at: null }, ACTOR);
      console.log(`QR release withdrawn for ${ev.slug}`);
    },
  },

  'registration:open': {
    usage: 'registration:open --event SLUG',
    run: async (db, o) => {
      const ev = await requireEventBySlug(db, req(o, 'event'));
      await updateEvent(db, ev.id, { registration_open: true }, ACTOR);
      console.log(`registration opened for ${ev.slug}`);
    },
  },

  'registration:close': {
    usage: 'registration:close --event SLUG',
    run: async (db, o) => {
      const ev = await requireEventBySlug(db, req(o, 'event'));
      await updateEvent(db, ev.id, { registration_open: false }, ACTOR);
      console.log(`registration closed for ${ev.slug}`);
    },
  },

  'guests:import': {
    usage:
      'guests:import --event SLUG --file guests.csv [--dry-run] [--map "email=E-Mail,first_name=Vorname,..."]\n' +
      '      (CSV: ; or , . Without --map the header names must be the field names; with --map the\n' +
      '       columns are matched by header name; unknown headers are listed.)',
    run: async (db, o) => {
      const ev = await requireEventBySlug(db, req(o, 'event'));
      const file = req(o, 'file');
      const text = await readFile(file, 'utf8');
      let rows: Record<string, string>[];
      const map = o.map;
      if (typeof map === 'string') {
        const table = readCsvTable(text);
        const lower = table.headers.map((h) => h.toLowerCase());
        const columns: Record<string, number> = {};
        for (const pair of map.split(',')) {
          const [field, header] = pair.split('=').map((x) => x.trim());
          const idx = lower.indexOf((header ?? '').toLowerCase());
          if (!field || idx < 0) throw new Error(`--map ${pair}: column not found. Columns: ${table.headers.join(' | ')}`);
          columns[field] = idx;
        }
        rows = applyColumns(table.records, parseColumnMap(JSON.stringify(columns), table.headers.length));
      } else {
        const parsed = parseCsv(text);
        if (!parsed.headers.includes('email')) throw new Error('CSV needs an "email" column (or use --map)');
        rows = parsed.rows;
      }
      const report = await importGuests(db, ev.id, rows, {
        dryRun: flag(o, 'dry-run'), source: 'csv', filename: path.basename(file), actor: ACTOR,
      });
      console.log(JSON.stringify(report, null, 2));
    },
  },

  'export:links': {
    usage: 'export:links --event SLUG [--out links.csv] [--sep comma]   (personal links + codes for the mail merge; handle as confidential)',
    run: async (db, o) => {
      const ev = await requireEventBySlug(db, req(o, 'event'));
      const appOrigin = (process.env.APP_ORIGIN ?? 'http://localhost:8081').replace(/\/$/, '');
      await writeOut(optStr(o, 'out'), await linksCsv(db, ev.id, appOrigin, csvSeparator(optStr(o, 'sep'))));
      await writeAudit(db, { ...ACTOR, action: 'export.links', objectType: 'event', objectId: ev.id });
    },
  },

  'export:registrations': {
    usage: 'export:registrations --event SLUG [--out registrations.csv] [--sep comma]   (default separator ;, use comma for English Excel)',
    run: async (db, o) => {
      const ev = await requireEventBySlug(db, req(o, 'event'));
      await writeOut(optStr(o, 'out'), await registrationsCsv(db, ev.id, ev.timezone, csvSeparator(optStr(o, 'sep'))));
      await writeAudit(db, { ...ACTOR, action: 'export.registrations', objectType: 'event', objectId: ev.id });
    },
  },

  'seed:demo': {
    usage: 'seed:demo --event SLUG [--count 20]   (fake guests on example.com; NEVER on production)',
    run: async (db, o) => {
      if (process.env.NODE_ENV === 'production') throw new Error('seed:demo is disabled when NODE_ENV=production');
      const ev = await requireEventBySlug(db, req(o, 'event'));
      const count = optNum(o, 'count') ?? 20;
      const rows = Array.from({ length: count }, (_, i) => {
        const first = FIRST[i % FIRST.length]!;
        const last = LAST[Math.floor(i / FIRST.length) % LAST.length]!;
        return {
          external_id: `DEMO-${String(i + 1).padStart(5, '0')}`,
          email: `${first}.${last}.${i + 1}@example.com`.toLowerCase(),
          first_name: first,
          last_name: last,
          company: COMPANY[i % COMPANY.length],
          job_title: TITLE[i % TITLE.length],
          locale: i % 4 === 3 ? 'en' : 'de',
          segment: i % 5 === 0 ? 'partner' : 'prospect',
        };
      });
      const report = await importGuests(db, ev.id, rows, { dryRun: false, source: 'api', actor: ACTOR });
      console.log(`demo guests: ${report.created} created, ${report.updated} updated, ${report.unchanged} unchanged`);
      const { rows: sample } = await db.query<{ email: string; invite_token: string; invite_code: string }>(
        `SELECT email::text AS email, invite_token, invite_code FROM guests WHERE event_id = $1 AND external_id LIKE 'DEMO-%'
         ORDER BY external_id LIMIT 5`, [ev.id]);
      const appOrigin = (process.env.APP_ORIGIN ?? 'http://localhost:8081').replace(/\/$/, '');
      console.log('\nfirst demo guests (test data only):');
      for (const s of sample) console.log(`  ${formatInviteCode(s.invite_code)}  ${appOrigin}/i/${s.invite_token}  ${s.email}`);
    },
  },

  'retention:due': {
    usage: 'retention:due [--days 30]   (events whose personal data is due for deletion; lists only, deletes nothing)',
    run: async (db, o) => {
      const days = optNum(o, 'days') ?? 30;
      const { rows } = await db.query<{ slug: string; last_day: string | null; delete_after: string; explicit: boolean; guests: number }>(
        `SELECT e.slug,
                to_char(max(d.day), 'YYYY-MM-DD') AS last_day,
                to_char(COALESCE(e.retention_delete_after, max(d.day) + $1::int), 'YYYY-MM-DD') AS delete_after,
                e.retention_delete_after IS NOT NULL AS explicit,
                (SELECT count(*)::int FROM guests g WHERE g.event_id = e.id) AS guests
         FROM events e LEFT JOIN event_days d ON d.event_id = e.id
         GROUP BY e.id ORDER BY delete_after NULLS LAST`,
        [days],
      );
      const today = new Date().toISOString().slice(0, 10);
      if (rows.length === 0) {
        console.log('no events');
        return;
      }
      for (const r of rows) {
        const due = r.delete_after && r.delete_after <= today && r.guests > 0;
        console.log(
          `${due ? 'DUE ' : '    '} ${r.slug.padEnd(28)} last day ${r.last_day ?? '-'}  delete after ${r.delete_after ?? '-'}` +
            `${r.explicit ? '' : ` (default ${days} days)`}  guests ${r.guests}`,
        );
      }
      console.log('\nDelete with: purge --event SLUG --confirm SLUG   (after the final CSV was handed over, briefing 8.5)');
    },
  },

  purge: {
    usage: 'purge --event SLUG --confirm SLUG [--external-id ID | --email ADDRESS]   (deletes personal data; counts remain)',
    run: async (db, o) => {
      const ev = await requireEventBySlug(db, req(o, 'event'));
      if (req(o, 'confirm') !== ev.slug) throw new Error('--confirm must repeat the event slug');
      const externalId = optStr(o, 'external-id');
      const email = optStr(o, 'email');
      const counts = externalId || email
        ? await purgeGuest(db, ev.id, { external_id: externalId, email }, ACTOR)
        : await purgeEvent(db, ev.id, ACTOR);
      console.log(JSON.stringify(counts, null, 2));
    },
  },

  'apikey:create': {
    usage: `apikey:create --name "crm adapter" --scopes guests:read,checkins:read [--event SLUG]   scopes: ${API_SCOPES.join(', ')}`,
    run: async (db, o) => {
      const scopes = req(o, 'scopes').split(',').map((s) => s.trim());
      for (const s of scopes) {
        if (!(API_SCOPES as readonly string[]).includes(s)) throw new Error(`unknown scope "${s}"`);
      }
      const eventId = optStr(o, 'event') ? (await requireEventBySlug(db, optStr(o, 'event')!)).id : null;
      const key = newApiKey();
      const id = uuidv7();
      await withTransaction(db, async (c) => {
        await c.query('INSERT INTO api_keys (id, name, key_hash, scopes, event_id) VALUES ($1,$2,$3,$4,$5)',
          [id, req(o, 'name'), sha256Hex(key), scopes as ApiScope[], eventId]);
        await writeAudit(c, { ...ACTOR, action: 'api_key.create', objectType: 'api_key', objectId: id, detail: { scopes, event_id: eventId } });
      });
      console.log(`API key ${id} created. It is shown ONCE; store it in the password manager now:\n\n${key}\n`);
    },
  },

  'apikey:revoke': {
    usage: 'apikey:revoke --id UUID',
    run: async (db, o) => {
      const id = req(o, 'id');
      await withTransaction(db, async (c) => {
        const { rowCount } = await c.query('UPDATE api_keys SET revoked_at = now() WHERE id = $1 AND revoked_at IS NULL', [id]);
        if (!rowCount) throw new Error('key not found or already revoked');
        await writeAudit(c, { ...ACTOR, action: 'api_key.revoke', objectType: 'api_key', objectId: id });
      });
      console.log(`API key ${id} revoked`);
    },
  },

  'admin:create': {
    usage: 'admin:create --email EMAIL [--password PASS]   (portal sign-in; without --password a temporary one is shown once; must be changed at first sign-in)',
    run: async (db, o) => {
      const temp = optStr(o, 'password') ?? tempPassword();
      const u = await createAdminUser(db, req(o, 'email'), temp, { mustChange: true });
      console.log(`Admin ${u.email} created.` + (optStr(o, 'password') ? '' : ` Temporary password (shown once): ${temp}`));
    },
  },

  'admin:reset-password': {
    usage: 'admin:reset-password --email EMAIL [--password PASS]   (forgotten password or locked out; ends all sessions)',
    run: async (db, o) => {
      const temp = optStr(o, 'password') ?? tempPassword();
      await resetAdminPassword(db, req(o, 'email'), temp);
      console.log(`Password reset for ${req(o, 'email')}. It must be changed at the next sign-in.` +
        (optStr(o, 'password') ? '' : ` Temporary password (shown once): ${temp}`));
    },
  },

  'staff:pin': {
    usage: 'staff:pin --event SLUG [--label "door team"] [--pin 12345678]   (creates or rotates; rotating ends its sessions)',
    run: async (db, o) => {
      const ev = await requireEventBySlug(db, req(o, 'event'));
      const label = optStr(o, 'label') ?? 'door team';
      const pin = optStr(o, 'pin') ?? String(randomInt(0, 100_000_000)).padStart(8, '0');
      const result = await setStaffPin(db, ev.id, label, pin, ACTOR);
      console.log(`${result.rotated ? 'Rotated' : 'Created'} staff PIN "${label}" for ${ev.slug}.` +
        (optStr(o, 'pin') ? '' : ` PIN (shown once, store it in the password manager): ${pin}`));
    },
  },
};

/** 16 random characters, easy to type (no 0/O, 1/l). */
function tempPassword(): string {
  const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789';
  return [...randomBytes(16)].map((b) => alphabet[b % alphabet.length]).join('');
}

/** Parse `--key value`, `--key=value` and bare `--flag` (true). Positional arguments are rejected. */
export function parseFlags(args: string[]): Opts {
  const out: Opts = {};
  for (let i = 0; i < args.length; i++) {
    const arg = args[i]!;
    if (!arg.startsWith('--')) throw new Error(`unexpected argument "${arg}" (options are --name value)`);
    const eq = arg.indexOf('=');
    if (eq > 2) {
      out[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const next = args[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      out[arg.slice(2)] = next;
      i++;
    } else {
      out[arg.slice(2)] = true;
    }
  }
  return out;
}

function printHelp(): void {
  console.log('Event Pass CLI\n\nUsage: npm run cli -- <command> [--options]\n\nCommands:');
  for (const cmd of Object.values(commands)) console.log(`  ${cmd.usage}`);
}

function describeError(err: unknown): string {
  const e = err as { message?: string; issues?: { path: PropertyKey[]; message: string }[] };
  if (Array.isArray(e.issues)) return e.issues.map((i) => `${i.path.join('.') || 'input'}: ${i.message}`).join('; ');
  return e.message ?? String(err);
}

async function main(argv: string[]): Promise<number> {
  const [name, ...rest] = argv;
  if (!name || name === 'help' || name === '--help') {
    printHelp();
    return 0;
  }
  const cmd = commands[name];
  if (!cmd) {
    console.error(`unknown command "${name}"`);
    printHelp();
    return 1;
  }
  let values: Opts;
  try {
    values = parseFlags(rest);
  } catch (err) {
    console.error(`error: ${(err as Error).message}`);
    return 1;
  }
  const url = process.env.DATABASE_URL;
  if (!url) {
    console.error('DATABASE_URL is not set');
    return 1;
  }
  const db = createPool(url);
  try {
    await cmd.run(db, values);
    return 0;
  } catch (err) {
    console.error(`error: ${describeError(err)}`);
    return 1;
  } finally {
    await db.end();
  }
}

process.exitCode = await main(process.argv.slice(2));
