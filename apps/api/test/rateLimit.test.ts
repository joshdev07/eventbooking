import { afterEach, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db.js';

// No database needed: limits are counted before any query, and the fake one finds nothing.
const db = { query: async () => ({ rows: [], rowCount: 0 }) } as unknown as Db;
let app: FastifyInstance;

const build = async (env: Record<string, string> = {}) => {
  app = await buildApp({ config: loadConfig({ NODE_ENV: 'test', DATABASE_URL: 'postgres://unused', TRUST_PROXY: 'true', ...env }), db, logger: false });
};
const resolveCode = async (ip: string, headers: Record<string, string> = {}) =>
  (await app.inject({ method: 'POST', url: '/v1/public/code/resolve', headers: { 'x-forwarded-for': ip, ...headers }, payload: { code: 'ZZZZ-ZZZZ' } })).statusCode;
const count = async (n: number, send: (i: number) => Promise<number>) => {
  let passed = 0;
  for (let i = 0; i < n; i++) if ((await send(i)) !== 429) passed++;
  return passed;
};

describe('rate limits per sender', () => {
  afterEach(() => app.close());

  it('one sender over the limit does not use up the global limit for other guests', async () => {
    await build();
    expect(await count(300, () => resolveCode('203.0.113.1'))).toBe(10);
    expect(await resolveCode('203.0.113.2')).toBe(404);
  });

  it('made-up X-Forwarded-For addresses are capped by the header the host sets', async () => {
    await build({ CLIENT_IP_HEADER: 'CF-Connecting-IP' });
    const peer = { 'cf-connecting-ip': '198.51.100.7' };
    expect(await count(150, (i) => resolveCode(`10.0.${i}.1`, peer))).toBe(100);
    // Another connection is not affected: the global limit (200) still has room.
    expect(await resolveCode('203.0.113.9', { 'cf-connecting-ip': '198.51.100.8' })).toBe(404);
  });

  it('web guests behind one proxy keep their own limit', async () => {
    await build({ CLIENT_IP_HEADER: 'cf-connecting-ip' });
    const peer = { 'cf-connecting-ip': '198.51.100.7' };
    expect(await count(12, () => resolveCode('203.0.113.1', peer))).toBe(10);
    expect(await resolveCode('203.0.113.2', peer)).toBe(404);
  });

  it('the header is ignored unless configured (a caller could set it)', async () => {
    await build();
    expect(await count(12, (i) => resolveCode('203.0.113.1', { 'cf-connecting-ip': `198.51.100.${i}` }))).toBe(10);
  });

  it('covers the admin login and the door PIN login', async () => {
    await build({ CLIENT_IP_HEADER: 'cf-connecting-ip' });
    const post = (url: string) => async (i: number) =>
      (await app.inject({ method: 'POST', url, headers: { 'x-forwarded-for': `10.1.${i}.1`, 'cf-connecting-ip': '198.51.100.7' }, payload: {} })).statusCode;
    expect(await count(120, post('/v1/admin/auth/login'))).toBe(100);
    expect(await count(220, post('/v1/staff/login'))).toBe(200);
  });
});
