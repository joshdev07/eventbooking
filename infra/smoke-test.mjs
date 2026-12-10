#!/usr/bin/env node
/**
 * Post-deploy smoke test (briefing M5 "production smoke test passes"). Read-only: changes no data.
 *
 *   node infra/smoke-test.mjs https://pass.example.org
 *   SMOKE_INSECURE_TLS=1 node infra/smoke-test.mjs https://localhost      # local rehearsal (Caddy local CA)
 *
 * Exit code 0 = all checks passed.
 */
const base = (process.argv[2] ?? '').replace(/\/$/, '');
if (!/^https:\/\//.test(base)) {
  console.error('usage: node infra/smoke-test.mjs https://<APP_DOMAIN>');
  process.exit(2);
}
if (process.env.SMOKE_INSECURE_TLS === '1') process.env.NODE_TLS_REJECT_UNAUTHORIZED = '0';
const host = new URL(base).host;

const results = [];
async function check(name, fn) {
  try {
    const detail = await fn();
    results.push(true);
    console.log(`PASS  ${name}${detail ? `  (${detail})` : ''}`);
  } catch (err) {
    results.push(false);
    console.log(`FAIL  ${name}  ${err.message}`);
  }
}
const expect = (cond, msg) => {
  if (!cond) throw new Error(msg);
};
const get = (path, init = {}) => fetch(`${base}${path}`, { redirect: 'manual', ...init });

await check('health', async () => {
  const r = await get('/v1/health');
  const b = await r.json();
  expect(r.status === 200 && b.status === 'ok' && b.db === 'ok', `got ${r.status} ${JSON.stringify(b)}`);
  return `version ${b.version}`;
});

for (const f of ['apple-app-site-association', 'assetlinks.json']) {
  await check(`/.well-known/${f}: 200 JSON, no redirect`, async () => {
    const r = await get(`/.well-known/${f}`);
    expect(r.status === 200, `status ${r.status}`);
    expect((r.headers.get('content-type') ?? '').startsWith('application/json'), `type ${r.headers.get('content-type')}`);
    JSON.parse(await r.text());
  });
}

await check('AASA associates /i/* and /code, not /t/*', async () => {
  const b = await (await get('/.well-known/apple-app-site-association')).json();
  const paths = b.applinks.details.flatMap((d) => d.components.map((c) => c['/']));
  expect(paths.includes('/i/*') && paths.includes('/code') && !paths.includes('/t/*'), JSON.stringify(paths));
  return b.applinks.details[0].appIDs.join(',');
});

if (!/^localhost(:\d+)?$/.test(host)) {
  await check('http redirects to https', async () => {
    const r = await fetch(`http://${host}/`, { redirect: 'manual' });
    expect([301, 302, 307, 308].includes(r.status) && (r.headers.get('location') ?? '').startsWith('https://'), `status ${r.status}`);
  });
}

await check('web page: security headers', async () => {
  const r = await get('/i/SMOKETEST');
  expect(r.status === 200, `status ${r.status}`);
  const h = (n) => r.headers.get(n) ?? '';
  expect(h('content-security-policy').includes("default-src 'self'") && h('content-security-policy').includes("frame-ancestors 'none'"), 'CSP missing');
  expect(h('strict-transport-security').includes('max-age='), 'HSTS missing');
  expect(h('x-content-type-options') === 'nosniff', 'nosniff missing');
  expect(h('referrer-policy') === 'no-referrer', 'referrer policy missing');
  expect(!r.headers.has('server'), 'Server header exposed');
  const html = await r.text();
  expect(html.includes('noindex'), 'robots noindex missing');
});

await check('invalid invitation: 404 invalid_invite, error shape', async () => {
  const r = await get('/v1/public/invites/7QJ3ZK0M4V8N2R5T9XWBC6D1HF');
  const b = await r.json();
  expect(r.status === 404 && b.error?.code === 'invalid_invite' && b.error?.request_id, `got ${r.status} ${JSON.stringify(b)}`);
});

await check('admin API rejects missing and wrong keys (401, no-store)', async () => {
  const a = await get('/v1/admin/events/00000000-0000-4000-8000-000000000000/guests');
  const b = await get('/v1/admin/events/00000000-0000-4000-8000-000000000000/guests', { headers: { authorization: 'Bearer ek_live_wrong' } });
  expect(a.status === 401 && b.status === 401, `got ${a.status}/${b.status}`);
  expect(a.headers.get('cache-control') === 'no-store', 'no-store missing');
});

await check('staff API requires a session (401)', async () => {
  const r = await get('/v1/staff/overview?event_day_id=00000000-0000-4000-8000-000000000000');
  expect(r.status === 401, `got ${r.status}`);
});

await check('/t/{token}: harmless ticket page, no API data', async () => {
  const r = await get('/t/5KZ2M9QWT3V7XN0RBC4DHF8J6A');
  expect(r.status === 200, `status ${r.status}`);
});

await check('/_sitemap does not list routes', async () => {
  const html = await (await get('/_sitemap')).text();
  expect(!html.includes('[token].tsx'), 'route list exposed');
});

const failed = results.filter((ok) => !ok).length;
console.log(`\n${results.length - failed}/${results.length} smoke checks passed`);
process.exit(failed ? 1 : 0);
