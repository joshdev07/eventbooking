/**
 * Load test for the capacity race (briefing 4.10, M1 acceptance): N parallel registrations
 * over real HTTP against a day with C places. Fails (exit 1) if the day is ever overbooked.
 *
 *   API_URL=http://localhost:3000 ADMIN_KEY=ek_live_... npx tsx scripts/load-registration.ts [requests=300] [capacity=200]
 *
 * Needs an API key with events:write, guests:write, links:read. Creates its own throwaway
 * event (slug load-<timestamp>) with fake example.com guests. Run on staging, never production.
 */
const API = (process.env.API_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const KEY = process.env.ADMIN_KEY;
const N = Number(process.argv[2] ?? 300);
const CAPACITY = Number(process.argv[3] ?? 200);

if (!KEY) {
  console.error('ADMIN_KEY is not set');
  process.exit(1);
}

async function call(method: string, path: string, body?: unknown, admin = true) {
  const res = await fetch(`${API}${path}`, {
    method,
    headers: { ...(admin ? { authorization: `Bearer ${KEY}` } : {}), ...(body !== undefined ? { 'content-type': 'application/json' } : {}) },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await res.text();
  return { status: res.status, text, json: () => JSON.parse(text) };
}

const slug = `load-${Date.now()}`;
const ev = await call('POST', '/v1/admin/events', { slug, name: 'Load test', privacy_version: 'load' });
if (ev.status !== 201) throw new Error(`create event: ${ev.status} ${ev.text}`);
const eventId = ev.json().id as string;
const day = await call('PUT', `/v1/admin/events/${eventId}/days/2030-01-01`, { capacity: CAPACITY });
const dayId = day.json().event_day_id as string;

const guests = Array.from({ length: N }, (_, i) => ({ email: `load${i}@example.com` }));
const imp = await call('POST', `/v1/admin/events/${eventId}/guests:import`, { guests });
if (imp.status !== 200) throw new Error(`import: ${imp.status} ${imp.text}`);

const links = await call('GET', `/v1/admin/events/${eventId}/export/links.csv`);
const tokens = links.text
  .split(/\r?\n/)
  .slice(1)
  .filter(Boolean)
  .map((line) => line.split(';')[2]!.split('/i/')[1]!);

console.log(`event ${slug}: ${tokens.length} guests, capacity ${CAPACITY}; firing ${tokens.length} parallel registrations …`);
const t0 = performance.now();
const results = await Promise.all(
  tokens.map(async (token) => {
    const t = performance.now();
    const r = await call('PUT', `/v1/public/invites/${token}/registration`, {
      event_day_id: dayId, party_size: 1, profile: {}, consent: { accepted: true, privacy_version: 'load' },
    }, false);
    return { status: r.status, ms: performance.now() - t };
  }),
);
const total = performance.now() - t0;

const byStatus = results.reduce<Record<number, number>>((acc, r) => ({ ...acc, [r.status]: (acc[r.status] ?? 0) + 1 }), {});
const lat = results.map((r) => r.ms).sort((a, b) => a - b);
const pct = (p: number) => Math.round(lat[Math.min(lat.length - 1, Math.floor((p / 100) * lat.length))]!);

const inv = await call('GET', `/v1/public/invites/${tokens[0]}`, undefined, false);
const free = inv.json().days[0].free as number;
const booked = CAPACITY - free;

console.log(JSON.stringify({ statuses: byStatus, booked, capacity: CAPACITY, total_ms: Math.round(total), p50_ms: pct(50), p95_ms: pct(95), p99_ms: pct(99) }, null, 2));

await call('POST', `/v1/admin/events/${eventId}/purge`, { confirm_slug: slug });

const ok = (byStatus[201] ?? 0) === booked && booked <= CAPACITY && (byStatus[201] ?? 0) + (byStatus[409] ?? 0) === N;
console.log(ok ? 'PASS: no overbooking' : 'FAIL');
process.exit(ok ? 0 : 1);
