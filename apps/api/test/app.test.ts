import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { FastifyInstance } from 'fastify';
import { buildApp, redactUrl } from '../src/app.js';
import { loadConfig } from '../src/config.js';
import type { Db } from '../src/db.js';

function fakeDb(ok: boolean): Db {
  return {
    query: async () => {
      if (!ok) throw new Error('connection refused');
      return { rows: [{ '?column?': 1 }], rowCount: 1 };
    },
  } as unknown as Db;
}

const config = loadConfig({
  NODE_ENV: 'test',
  DATABASE_URL: 'postgres://unused',
  APP_VERSION: '0.1.0-test',
  IOS_TEAM_ID: 'ABCDE12345',
  IOS_BUNDLE_ID: 'org.example.eventpass',
  ANDROID_PACKAGE: 'org.example.eventpass',
  ANDROID_SHA256_FINGERPRINTS: 'AA:BB,CC:DD',
});

describe('app skeleton', () => {
  let app: FastifyInstance;
  let broken: FastifyInstance;

  beforeAll(async () => {
    app = await buildApp({ config, db: fakeDb(true), logger: false });
    broken = await buildApp({ config, db: fakeDb(false), logger: false });
  });
  afterAll(async () => {
    await app.close();
    await broken.close();
  });

  it('GET /v1/health returns ok with version', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/health' });
    expect(res.statusCode).toBe(200);
    expect(res.json()).toEqual({ status: 'ok', db: 'ok', version: '0.1.0-test' });
    expect(res.headers['x-content-type-options']).toBe('nosniff');
    expect(res.headers['x-request-id']).toBeTruthy();
  });

  it('GET /v1/health reports a database failure with 503', async () => {
    const res = await broken.inject({ method: 'GET', url: '/v1/health' });
    expect(res.statusCode).toBe(503);
    expect(res.json()).toMatchObject({ status: 'degraded', db: 'error' });
  });

  it('serves the AASA file as JSON without redirect, /t/* not associated', async () => {
    const res = await app.inject({ method: 'GET', url: '/.well-known/apple-app-site-association' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    const body = res.json();
    expect(body.applinks.details[0].appIDs).toEqual(['ABCDE12345.org.example.eventpass']);
    const paths = body.applinks.details[0].components.map((c: { '/': string }) => c['/']);
    expect(paths).toEqual(['/i/*', '/code', '/staff']);
    expect(paths).not.toContain('/t/*');
  });

  it('serves assetlinks.json with all fingerprints', async () => {
    const res = await app.inject({ method: 'GET', url: '/.well-known/assetlinks.json' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['content-type']).toMatch(/^application\/json/);
    expect(res.json()[0].target).toEqual({
      namespace: 'android_app',
      package_name: 'org.example.eventpass',
      sha256_cert_fingerprints: ['AA:BB', 'CC:DD'],
    });
  });

  it('uses the common error shape for unknown routes', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/nope' });
    expect(res.statusCode).toBe(404);
    expect(res.json()).toMatchObject({ error: { code: 'not_found' } });
    expect(res.json().error.request_id).toBeTruthy();
  });

  it('sends no-store on staff and admin routes', async () => {
    const res = await app.inject({ method: 'GET', url: '/v1/admin/anything' });
    expect(res.headers['cache-control']).toBe('no-store');
  });

  it('redacts tokens and search terms from logged URLs', () => {
    expect(redactUrl('/v1/public/invites/7QJ3ZK0M4V8N2R5T9XWBC6D1HF/ticket')).toBe('/v1/public/invites/:token/ticket');
    expect(redactUrl('/i/7QJ3ZK0M4V8N2R5T9XWBC6D1HF')).toBe('/i/:token');
    expect(redactUrl('/v1/staff/guests?event_day_id=x&q=muster')).toBe('/v1/staff/guests?event_day_id=x&q=***');
  });
});
