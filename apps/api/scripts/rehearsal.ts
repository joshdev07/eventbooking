/**
 * Dress rehearsal (briefing M6, T-56 to T-60) against a running API, over real HTTP.
 * Creates its own throwaway event with fake example.com guests, runs the door drill with two
 * devices, checks exports against the live overview, and finally purges the event.
 *
 *   API_URL=http://localhost:3000 ADMIN_KEY=ek_live_... npx tsx scripts/rehearsal.ts
 *
 * The key needs: events:write, guests:write, guests:read, links:read, exports:read, purge:write.
 * Run on staging or locally, never on production.
 */
const API = (process.env.API_URL ?? 'http://localhost:3000').replace(/\/$/, '');
const KEY = process.env.ADMIN_KEY;
if (!KEY) {
  console.error('ADMIN_KEY is not set');
  process.exit(1);
}

const PIN = '86420975';
const CAPACITY = 200;
const results: { id: string; ok: boolean; detail: string }[] = [];
const check = (id: string, ok: boolean, detail: string) => {
  results.push({ id, ok, detail });
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${id}  ${detail}`);
};
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function call<T = unknown>(method: string, path: string, opts: { body?: unknown; auth?: string; text?: boolean } = {}) {
  const headers: Record<string, string> = {};
  if (opts.auth) headers.authorization = `Bearer ${opts.auth}`;
  let body: string | undefined;
  if (typeof opts.body === 'string') {
    headers['content-type'] = 'text/csv';
    body = opts.body;
  } else if (opts.body !== undefined) {
    headers['content-type'] = 'application/json';
    body = JSON.stringify(opts.body);
  }
  const res = await fetch(`${API}${path}`, { method, headers, body });
  const raw = await res.text();
  return { status: res.status, raw, json: (opts.text ? null : raw ? JSON.parse(raw) : null) as T };
}

/** Minimal `;` CSV reader for our own exports (BOM, quoted fields). */
function readCsv(text: string): Record<string, string>[] {
  const lines = (text.charCodeAt(0) === 0xfeff ? text.slice(1) : text).split(/\r?\n/).filter(Boolean);
  const split = (l: string) => {
    const out: string[] = [];
    let cur = '';
    let q = false;
    for (let i = 0; i < l.length; i++) {
      const c = l[i]!;
      if (q) {
        if (c === '"' && l[i + 1] === '"') { cur += '"'; i++; } else if (c === '"') q = false; else cur += c;
      } else if (c === '"') q = true;
      else if (c === ';') { out.push(cur); cur = ''; } else cur += c;
    }
    out.push(cur);
    return out;
  };
  const [head, ...rows] = lines.map(split);
  return rows.map((r) => Object.fromEntries(head!.map((h, i) => [h, r[i] ?? ''])));
}

async function main() {
  const slug = `rehearsal-${Date.now()}`;
  console.log(`API ${API}, event ${slug}\n`);

  // ---- setup
  const ev = await call<{ id: string }>('POST', '/v1/admin/events', { auth: KEY, body: { slug, name: 'Dress rehearsal', privacy_version: 'r1' } });
  if (ev.status !== 201) throw new Error(`create event: ${ev.status} ${ev.raw}`);
  const eventId = ev.json.id;
  const dayIds: string[] = [];
  for (const day of ['2030-03-01', '2030-03-02']) {
    const d = await call<{ event_day_id: string }>('PUT', `/v1/admin/events/${eventId}/days/${day}`, { auth: KEY, body: { capacity: CAPACITY } });
    dayIds.push(d.json.event_day_id);
  }
  const [day1, day2] = dayIds as [string, string];
  await call('POST', `/v1/admin/events/${eventId}/staff-access`, { auth: KEY, body: { label: 'rehearsal', pin: PIN } });

  try {
    // ---- T-56: import 400, release QR, register 200 per day
    const csv = ['external_id;email;first_name;last_name;company']
      .concat(Array.from({ length: 400 }, (_, i) => `RH-${i + 1};guest${i + 1}@example.com;Guest${i + 1};Rehearsal;Company ${i % 17}`))
      .join('\n');
    const imp = await call<{ created: number; rejected: number }>('POST', `/v1/admin/events/${eventId}/guests:import?filename=rehearsal.csv`, { auth: KEY, body: csv });
    check('T-56a', imp.json.created === 400 && imp.json.rejected === 0, `import report: ${imp.json.created} created, ${imp.json.rejected} rejected`);

    await call('PATCH', `/v1/admin/events/${eventId}`, { auth: KEY, body: { qr_released_at: new Date(Date.now() - 1000).toISOString() } });
    const links = readCsv((await call('GET', `/v1/admin/events/${eventId}/export/links.csv`, { auth: KEY, text: true })).raw);
    const tokens = links.map((l) => l.invite_link!.split('/i/')[1]!);

    const reg = (token: string, dayId: string) =>
      call('PUT', `/v1/public/invites/${token}/registration`, { body: { event_day_id: dayId, party_size: 1, profile: {}, consent: { accepted: true, privacy_version: 'r1' } } });
    const r1 = await Promise.all(tokens.slice(0, 200).map((t) => reg(t, day1)));
    const r2 = await Promise.all(tokens.slice(200, 400).map((t) => reg(t, day2)));
    check('T-56b', r1.every((r) => r.status === 201) && r2.every((r) => r.status === 201), `200 + 200 registrations created`);

    // Limit holds: moving 10 guests from day 2 to the full day 1 must be refused.
    const extra = await Promise.all(tokens.slice(390, 400).map((t) => reg(t, day1)));
    check('T-56c', extra.every((r) => r.status === 409 && (r.json as { error: { code: string } }).error.code === 'day_full'), `10 extra on a full day: all 409 day_full`);

    // ---- T-57: door drill, two devices
    const login = async () => (await call<{ token: string }>('POST', '/v1/staff/login', { body: { event_slug: slug, pin: PIN } })).json.token;
    const [devA, devB] = [await login(), await login()];
    const ticket = async (token: string) => (await call<{ qr_text: string }>('GET', `/v1/public/invites/${token}/ticket`)).json.qr_text;
    const scan = (dev: string, qr: string, dayId = day1) => call<{ result: string; color: string; checkin_id?: string }>('POST', '/v1/staff/scan', { auth: dev, body: { event_day_id: dayId, qr_text: qr } });

    // 3 guests of day 1 cancel before the door; their old tickets are scanned later.
    const cancelTokens = tokens.slice(60, 63);
    const cancelQrs = await Promise.all(cancelTokens.map(ticket));
    for (const t of cancelTokens) await call('DELETE', `/v1/public/invites/${t}/registration`);

    const validQrs = await Promise.all(tokens.slice(0, 60).map(ticket));
    const wrongDayQrs = await Promise.all(tokens.slice(200, 205).map(ticket));

    // Two devices work through the queue in parallel at a door-like pace (< 10 scans/s each).
    const queue = [...validQrs];
    const tally: Record<string, number> = {};
    const firstCheckins: string[] = [];
    const device = async (dev: string) => {
      for (let qr = queue.shift(); qr; qr = queue.shift()) {
        const r = await scan(dev, qr);
        tally[r.json.result] = (tally[r.json.result] ?? 0) + 1;
        if (r.json.checkin_id) firstCheckins.push(r.json.checkin_id);
        await sleep(120);
      }
    };
    await Promise.all([device(devA), device(devB)]);
    // Like a real door: one scan after another per device, never a burst (the API allows
    // at most 10 scans per second per device and answers 429 above that).
    const paced = async (dev: string, qrs: string[]) => {
      const out = [];
      for (const qr of qrs) {
        out.push(await scan(dev, qr));
        await sleep(120);
      }
      return out;
    };
    const dupes = await paced(devB, validQrs.slice(0, 5));
    const wrong = await paced(devA, wrongDayQrs);
    const cancelled = await paced(devB, cancelQrs);
    const ov = (await call<{ checked_in_headcount: number; registered_headcount: number }>('GET', `/v1/staff/overview?event_day_id=${day1}`, { auth: devA })).json;

    check('T-57a', tally.ok === 60, `60 valid tickets on two devices: ${JSON.stringify(tally)}`);
    check('T-57b', dupes.every((r) => r.json.result === 'already_checked_in' && r.json.color === 'red'), `5 duplicates: all red already_checked_in`);
    check('T-57c', wrong.every((r) => r.json.result === 'wrong_day'), `5 wrong-day tickets: all red wrong_day`);
    check('T-57d', cancelled.every((r) => r.json.result === 'cancelled'), `3 cancelled registrations: all red cancelled`);
    check('T-57e', ov.checked_in_headcount === 60 && ov.registered_headcount === 197, `overview: ${ov.checked_in_headcount} checked in, ${ov.registered_headcount} registered (200 - 3 cancelled)`);

    // ---- T-58: undo drill
    for (const id of firstCheckins.slice(0, 3)) {
      await call('POST', `/v1/staff/checkins/${id}/undo`, { auth: devA, body: { reason: 'rehearsal mis-scan' } });
    }
    const afterUndo = (await call<{ checked_in_headcount: number }>('GET', `/v1/staff/overview?event_day_id=${day1}`, { auth: devA })).json.checked_in_headcount;
    // Re-scan the three undone tickets: they must be green again.
    const undoneQrs: string[] = [];
    const list = await call<{ items: { id: string; registration_id: string; undone_at: string | null }[] }>('GET', `/v1/admin/events/${eventId}/checkins?limit=500`, { auth: KEY });
    const undoneRegs = new Set(list.json.items.filter((c) => c.undone_at).map((c) => c.registration_id));
    for (const [i, t] of tokens.slice(0, 60).entries()) {
      const inv = await call<{ registration: { id: string } }>('GET', `/v1/public/invites/${t}`);
      if (undoneRegs.has(inv.json.registration.id)) undoneQrs.push(validQrs[i]!);
    }
    const again = [];
    for (const qr of undoneQrs) {
      again.push(await scan(devB, qr));
      await sleep(120);
    }
    const afterRescan = (await call<{ checked_in_headcount: number }>('GET', `/v1/staff/overview?event_day_id=${day1}`, { auth: devA })).json.checked_in_headcount;
    check('T-58', afterUndo === 57 && undoneQrs.length === 3 && again.every((r) => r.json.color === 'green') && afterRescan === 60,
      `undo 3 -> ${afterUndo}; re-scan of the 3 undone tickets green -> ${afterRescan}`);

    // ---- T-59: exports equal the live overview
    const regs = readCsv((await call('GET', `/v1/admin/events/${eventId}/export/registrations.csv`, { auth: KEY, text: true })).raw);
    const day1Rows = regs.filter((r) => r.day === '2030-03-01' && r.registration_status === 'confirmed');
    const csvChecked = day1Rows.filter((r) => r.checked_in === 'yes').reduce((s, r) => s + Number(r.checked_in_party_size || 0), 0);
    const dayList = readCsv((await call('GET', `/v1/staff/export/day.csv?event_day_id=${day1}`, { auth: devA, text: true })).raw);
    const finalOv = (await call<{ checked_in_headcount: number; registered_headcount: number }>('GET', `/v1/staff/overview?event_day_id=${day1}`, { auth: devA })).json;
    check('T-59', csvChecked === finalOv.checked_in_headcount && day1Rows.length === finalOv.registered_headcount
      && dayList.length === finalOv.registered_headcount && dayList.filter((r) => r.checked_in === 'yes').length === finalOv.checked_in_headcount,
      `registrations.csv: ${day1Rows.length} registered / ${csvChecked} checked in; day list: ${dayList.length} rows; overview: ${finalOv.registered_headcount} / ${finalOv.checked_in_headcount}`);
  } finally {
    // ---- T-60: purge
    const purge = await call<Record<string, number>>('POST', `/v1/admin/events/${eventId}/purge`, { auth: KEY, body: { confirm_slug: slug } });
    const left = await call<{ items: unknown[] }>('GET', `/v1/admin/events/${eventId}/guests?limit=10`, { auth: KEY });
    const feed = await call<{ items: { payload: object }[] }>('GET', `/v1/admin/events/${eventId}/changes?after_seq=0&limit=500`, { auth: KEY });
    const payloadsLeft = feed.json.items.filter((i) => Object.keys(i.payload).length > 0).length;
    check('T-60', purge.status === 200 && left.json.items.length === 0 && payloadsLeft === 0 && feed.json.items.length > 0,
      `purge: ${JSON.stringify(purge.json)}; guests left ${left.json.items.length}; change-feed entries kept ${feed.json.items.length}, with data ${payloadsLeft}`);
  }

  const failed = results.filter((r) => !r.ok);
  console.log(`\n${results.length - failed.length}/${results.length} checks passed`);
  process.exit(failed.length ? 1 : 0);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
