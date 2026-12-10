/**
 * Admin portal sign-in: first admin from the environment, forced password change, lockout,
 * idle timeout, sessions, and what a signed-in admin may do. Against a real PostgreSQL.
 */
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { bootstrapAdmin, createAdminUser, resetAdminPassword } from '../src/services/adminAuth.js';
import { createEvent, setupApp, TEST_DB, type TestCtx } from './helpers.js';

const EMAIL = 'admin@example.com';
const FIRST = 'first-Temporary-pass-1';
const MINE = 'my own long password 2027';

describe.skipIf(!TEST_DB)('admin portal sign-in', () => {
  let ctx: TestCtx;
  let token: string;

  // Each test signs in from its own address, so the per-IP limit (10/min) does not interfere.
  let ip = '10.0.0.1';
  const login = (email: string, password: string, ua = 'Mozilla/5.0 (Windows NT 10.0) Chrome/130') =>
    ctx.app.inject({ method: 'POST', url: '/v1/admin/auth/login', payload: { email, password }, headers: { 'user-agent': ua }, remoteAddress: ip });
  const as = (t: string) => ({ authorization: `Bearer ${t}` });

  beforeAll(async () => {
    ctx = await setupApp();
    await bootstrapAdmin(ctx.db, EMAIL, FIRST, () => undefined);
    // Second call does nothing: an admin exists already.
    await bootstrapAdmin(ctx.db, 'other@example.com', 'another-long-password', () => undefined);
  });
  afterAll(async () => {
    await ctx?.close();
  });
  let n = 1;
  beforeEach(() => {
    ip = `10.0.0.${++n}`;
  });

  it('bootstrap creates exactly one admin, password stored hashed', async () => {
    const { rows } = await ctx.db.query('SELECT email::text AS email, password_hash, must_change_password FROM admin_users');
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ email: EMAIL, must_change_password: true });
    expect(rows[0].password_hash).toMatch(/^\$argon2id\$/);
  });

  it('wrong password and unknown email give the same 401', async () => {
    const a = await login(EMAIL, 'wrong-password-xyz');
    const b = await login('nobody@example.com', 'wrong-password-xyz');
    expect(a.statusCode).toBe(401);
    expect(b.statusCode).toBe(401);
    expect(a.json().error.message).toBe(b.json().error.message);
  });

  it('first sign-in must change the password before anything else', async () => {
    const res = await login(' Admin@Example.com ', FIRST);
    expect(res.statusCode).toBe(200);
    const body = res.json();
    expect(body.token).toMatch(/^eas_/);
    expect(body.admin).toEqual({ email: EMAIL, must_change_password: true });
    expect(body.idle_timeout_minutes).toBe(60);
    token = body.token;

    const blocked = await ctx.app.inject({ method: 'GET', url: '/v1/admin/events', headers: as(token) });
    expect(blocked.statusCode).toBe(403);
    expect(blocked.json().error.code).toBe('password_change_required');
    expect((await ctx.app.inject({ method: 'GET', url: '/v1/admin/auth/session', headers: as(token) })).json())
      .toMatchObject({ email: EMAIL, must_change_password: true });

    const short = await ctx.app.inject({ method: 'POST', url: '/v1/admin/auth/password', headers: as(token), payload: { current_password: FIRST, new_password: 'short' } });
    expect(short.statusCode).toBe(400);
    const wrongCurrent = await ctx.app.inject({ method: 'POST', url: '/v1/admin/auth/password', headers: as(token), payload: { current_password: 'nope-nope-nope', new_password: MINE } });
    expect(wrongCurrent.statusCode).toBe(400);
    const ok = await ctx.app.inject({ method: 'POST', url: '/v1/admin/auth/password', headers: as(token), payload: { current_password: FIRST, new_password: MINE } });
    expect(ok.statusCode).toBe(200);

    expect((await ctx.app.inject({ method: 'GET', url: '/v1/admin/events', headers: as(token) })).statusCode).toBe(200);
    expect((await login(EMAIL, FIRST)).statusCode).toBe(401);
  });

  it('signed-in admin can create events and days, audited as admin; purge is not allowed', async () => {
    const ev = await ctx.app.inject({ method: 'POST', url: '/v1/admin/events', headers: as(token), payload: { slug: 'portal-made', name: 'Made in the portal', registration_open: false } });
    expect(ev.statusCode).toBe(201);
    const id = ev.json().id as string;
    const day = await ctx.app.inject({ method: 'PUT', url: `/v1/admin/events/${id}/days/2027-03-01`, headers: as(token), payload: { capacity: 50, label: 'Day 1' } });
    expect(day.statusCode).toBe(200);
    const audit = await ctx.db.query(`SELECT actor_type FROM audit_log WHERE action = 'event.create' AND object_id = $1`, [id]);
    expect(audit.rows[0]?.actor_type).toBe('admin');
    const purge = await ctx.app.inject({ method: 'POST', url: `/v1/admin/events/${id}/purge`, headers: as(token), payload: { confirm_slug: 'portal-made' } });
    expect(purge.statusCode).toBe(403);
    // API keys still work next to admin sessions.
    const other = await createEvent(ctx, { slug: 'via-key' });
    expect((await ctx.app.inject({ method: 'GET', url: `/v1/admin/events/${other.eventId}`, headers: as(token) })).statusCode).toBe(200);
  });

  it('sessions: list, end others, changing the password ends other sessions', async () => {
    const second = (await login(EMAIL, MINE, 'Mozilla/5.0 (iPhone) Safari/605')).json().token as string;
    const list = (await ctx.app.inject({ method: 'GET', url: '/v1/admin/auth/sessions', headers: as(token) })).json().items;
    expect(list.length).toBeGreaterThanOrEqual(2);
    expect(list.filter((s: { current: boolean }) => s.current)).toHaveLength(1);
    expect(JSON.stringify(list)).not.toMatch(/eas_/);

    const ended = await ctx.app.inject({ method: 'POST', url: '/v1/admin/auth/sessions/end-others', headers: as(token) });
    expect(ended.json().ended).toBeGreaterThanOrEqual(1);
    expect((await ctx.app.inject({ method: 'GET', url: '/v1/admin/auth/session', headers: as(second) })).statusCode).toBe(401);
    expect((await ctx.app.inject({ method: 'GET', url: '/v1/admin/auth/session', headers: as(token) })).statusCode).toBe(200);

    const third = (await login(EMAIL, MINE)).json().token as string;
    const next = 'a brand new password 2027';
    await ctx.app.inject({ method: 'POST', url: '/v1/admin/auth/password', headers: as(token), payload: { current_password: MINE, new_password: next } });
    expect((await ctx.app.inject({ method: 'GET', url: '/v1/admin/auth/session', headers: as(third) })).statusCode).toBe(401);
    expect((await ctx.app.inject({ method: 'GET', url: '/v1/admin/auth/session', headers: as(token) })).statusCode).toBe(200);
  });

  it('idle for more than 60 minutes -> signed out', async () => {
    const t = (await login(EMAIL, 'a brand new password 2027')).json().token as string;
    await ctx.db.query(`UPDATE admin_sessions SET last_seen_at = now() - interval '61 minutes' WHERE token_hash = encode(sha256($1::bytea), 'hex')`, [t]);
    const res = await ctx.app.inject({ method: 'GET', url: '/v1/admin/events', headers: as(t) });
    expect(res.statusCode).toBe(401);
    const { rows } = await ctx.db.query(`SELECT 1 FROM admin_sessions WHERE token_hash = encode(sha256($1::bytea), 'hex')`, [t]);
    expect(rows).toHaveLength(0);
  });

  it('logout ends the session', async () => {
    const t = (await login(EMAIL, 'a brand new password 2027')).json().token as string;
    expect((await ctx.app.inject({ method: 'POST', url: '/v1/admin/auth/logout', headers: as(t) })).statusCode).toBe(204);
    expect((await ctx.app.inject({ method: 'GET', url: '/v1/admin/auth/session', headers: as(t) })).statusCode).toBe(401);
  });

  it('5 wrong passwords lock the account, even the right password is refused; CLI reset unlocks', async () => {
    await createAdminUser(ctx.db, 'locked@example.com', 'right-password-123', { mustChange: false });
    for (let i = 0; i < 4; i++) expect((await login('locked@example.com', `wrong-${i}-xxxxxxxx`)).statusCode).toBe(401);
    const fifth = await login('locked@example.com', 'wrong-5-xxxxxxxx');
    expect(fifth.statusCode).toBe(423);
    expect(fifth.json().error.code).toBe('account_locked');
    expect(fifth.headers['retry-after']).toBeDefined();
    expect((await login('locked@example.com', 'right-password-123')).statusCode).toBe(423);

    await resetAdminPassword(ctx.db, 'locked@example.com', 'temporary-pass-999');
    const after = await login('locked@example.com', 'temporary-pass-999');
    expect(after.statusCode).toBe(200);
    expect(after.json().admin.must_change_password).toBe(true);
  });

  it('more than 10 sign-ins per minute from one address -> 429', async () => {
    const codes: number[] = [];
    for (let i = 0; i < 11; i++) codes.push((await login(EMAIL, `wrong-${i}-yyyyyyyy`)).statusCode);
    expect(codes.slice(0, 4)).toEqual([401, 401, 401, 401]);
    expect(codes[10]).toBe(429);
  });

  it('session token is not an API key and an API key is not a session', async () => {
    expect((await ctx.app.inject({ method: 'GET', url: '/v1/admin/auth/session', headers: as(ctx.adminKey) })).statusCode).toBe(401);
    expect((await ctx.app.inject({ method: 'GET', url: '/v1/admin/events', headers: as('eas_made-up-token') })).statusCode).toBe(401);
  });
});
