/**
 * Public event theme: every app screen loads the event's look by slug. No personal data in it.
 */
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { AppLook } from '@event-pass/schema';
import { setAppLook } from '../src/services/appLook.js';
import { createEvent, setupApp, TEST_DB, type TestCtx } from './helpers.js';

describe.skipIf(!TEST_DB)('GET /v1/public/events/:slug/theme', () => {
  let ctx: TestCtx;
  let slug: string;

  beforeAll(async () => {
    ctx = await setupApp();
    const ev = await createEvent(ctx, { slug: 'theme-test' });
    slug = 'theme-test';
    const theme = { colors: { primary: '#141414', accent: '#046BD2' }, logo_url: 'https://example.com/logo.png' };
    await ctx.db.query('UPDATE events SET theme = $2 WHERE id = $1', [ev.eventId, JSON.stringify(theme)]);
  });
  afterAll(async () => {
    await ctx?.close();
  });

  it('returns slug, name and theme only, cacheable', async () => {
    const res = await ctx.app.inject({ method: 'GET', url: `/v1/public/events/${slug}/theme` });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    expect(Object.keys(res.json()).sort()).toEqual(['name', 'slug', 'theme']);
    expect(res.json().theme).toEqual({ colors: { primary: '#141414', accent: '#046BD2' }, logo_url: 'https://example.com/logo.png' });
  });

  it('unknown and malformed slugs get the same 404', async () => {
    const a = await ctx.app.inject({ method: 'GET', url: '/v1/public/events/no-such-event/theme' });
    const b = await ctx.app.inject({ method: 'GET', url: `/v1/public/events/${encodeURIComponent('Bad Slug!')}/theme` });
    expect(a.statusCode).toBe(404);
    expect(b.statusCode).toBe(404);
    expect(a.json().error.code).toBe('not_found');
    expect(b.json().error.code).toBe('not_found');
  });
});

describe.skipIf(!TEST_DB)('GET /v1/public/theme (app-wide look, D16)', () => {
  let ctx: TestCtx;

  beforeAll(async () => {
    ctx = await setupApp();
  });
  afterAll(async () => {
    await ctx?.close();
  });

  it('is empty until set, then the same look for everyone, cacheable', async () => {
    await ctx.db.query("DELETE FROM app_settings WHERE key = 'look'");
    const before = await ctx.app.inject({ method: 'GET', url: '/v1/public/theme' });
    expect(before.statusCode).toBe(200);
    expect(before.json()).toEqual({ theme: {} });

    const look = { colors: { primary: '#141414', accent: '#046BD2' }, logo_url: 'https://example.com/logo.svg' };
    await setAppLook(ctx.db, AppLook.parse(look), { actorType: 'system', actorId: 'test' });
    const res = await ctx.app.inject({ method: 'GET', url: '/v1/public/theme' });
    expect(res.statusCode).toBe(200);
    expect(res.headers['cache-control']).toBe('public, max-age=300');
    expect(res.json()).toEqual({ theme: look });
    const audit = await ctx.db.query("SELECT 1 FROM audit_log WHERE action = 'app_look.set'");
    expect(audit.rowCount).toBeGreaterThan(0);
  });

  it('the app-wide look accepts only colours and logo', () => {
    expect(AppLook.safeParse({ texts: { de: {} } }).success).toBe(false);
  });
});
