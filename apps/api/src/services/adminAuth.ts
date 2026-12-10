/**
 * Admin portal sign-in: email + password (argon2id), server-side sessions with an idle timeout.
 *
 * - The first admin comes from ADMIN_EMAIL / ADMIN_INITIAL_PASSWORD (environment, never the
 *   repo) when no admin exists yet, or from the CLI (`admin:create`). That first password must be
 *   changed at the first sign-in.
 * - Session: random token, stored hashed. Ends after 60 minutes without a request or 12 hours
 *   after sign-in. Changing the password ends all other sessions.
 * - 5 wrong passwords lock the account for 15 minutes (the correct one is refused while locked).
 */
import { randomBytes } from 'node:crypto';
import { hash as argon2Hash, verify as argon2Verify } from '@node-rs/argon2';
import {
  ADMIN_LOCK_MINUTES,
  ADMIN_LOGIN_MAX_FAILURES,
  ADMIN_PASSWORD_MIN_LENGTH,
  ADMIN_SESSION_IDLE_MINUTES,
  ADMIN_SESSION_MAX_HOURS,
  ADMIN_SESSION_PREFIX,
} from '@event-pass/schema/constants';
import { withTransaction, type Db, type Queryable } from '../db.js';
import { writeAudit } from '../lib/audit.js';
import { ApiError } from '../lib/errors.js';
import { uuidv7 } from '../lib/ids.js';
import { sha256Hex } from '../lib/tokens.js';
import { ARGON2_OPTIONS } from './events.js';

export interface AdminPrincipal {
  userId: string;
  sessionId: string;
  email: string;
  mustChangePassword: boolean;
}

const IDLE_MS = ADMIN_SESSION_IDLE_MINUTES * 60_000;
const MAX_MS = ADMIN_SESSION_MAX_HOURS * 3_600_000;
/** last_seen_at is written at most once a minute per session. */
const TOUCH_MS = 60_000;
// Verified against for unknown emails, so the response time does not reveal whether an account exists.
let dummyHash: Promise<string> | null = null;

export function newAdminSessionToken(): string {
  return ADMIN_SESSION_PREFIX + randomBytes(32).toString('base64url');
}

export function checkPasswordRules(password: string): void {
  if (password.length < ADMIN_PASSWORD_MIN_LENGTH) {
    throw new ApiError(400, 'validation_failed', `The password needs at least ${ADMIN_PASSWORD_MIN_LENGTH} characters.`);
  }
  if (password.length > 200) throw new ApiError(400, 'validation_failed', 'The password is too long (max. 200 characters).');
  if (/^(.)\1+$/.test(password)) throw new ApiError(400, 'validation_failed', 'The password cannot be one repeated character.');
}

const normEmail = (email: string) => email.trim().toLowerCase();

/** Create an admin (CLI, bootstrap). The password must be changed at the first sign-in unless told otherwise. */
export async function createAdminUser(
  db: Queryable,
  email: string,
  password: string,
  opts: { mustChange?: boolean; actor?: { actorType: 'system'; actorId: null } } = {},
): Promise<{ id: string; email: string }> {
  checkPasswordRules(password);
  const id = uuidv7();
  const hash = await argon2Hash(password, ARGON2_OPTIONS);
  const res = await db.query(
    `INSERT INTO admin_users (id, email, password_hash, must_change_password) VALUES ($1,$2,$3,$4)
     ON CONFLICT (email) DO NOTHING`,
    [id, normEmail(email), hash, opts.mustChange ?? true],
  );
  if (!res.rowCount) throw new ApiError(409, 'conflict', 'An admin with this email already exists.');
  await writeAudit(db, { actorType: 'system', actorId: null, action: 'admin_user.create', objectType: 'admin_user', objectId: id });
  return { id, email: normEmail(email) };
}

/** On server start: create the first admin from the environment if there is none yet. */
export async function bootstrapAdmin(db: Db, email: string | undefined, password: string | undefined, log: (m: string) => void): Promise<void> {
  if (!email || !password) return;
  const { rows } = await db.query<{ n: number }>('SELECT count(*)::int AS n FROM admin_users');
  if ((rows[0]?.n ?? 0) > 0) return;
  await createAdminUser(db, email, password, { mustChange: true });
  log(`first admin ${normEmail(email)} created from ADMIN_EMAIL / ADMIN_INITIAL_PASSWORD (password must be changed at first sign-in)`);
}

/** Set a new temporary password (CLI recovery). Ends all sessions and unlocks the account. */
export async function resetAdminPassword(db: Db, email: string, password: string): Promise<void> {
  checkPasswordRules(password);
  const hash = await argon2Hash(password, ARGON2_OPTIONS);
  await withTransaction(db, async (c) => {
    const { rows } = await c.query<{ id: string }>(
      `UPDATE admin_users SET password_hash = $2, must_change_password = true, failed_attempts = 0, locked_until = NULL
       WHERE email = $1 RETURNING id`,
      [normEmail(email), hash],
    );
    const u = rows[0];
    if (!u) throw new ApiError(404, 'not_found', 'No admin with this email.');
    await c.query('DELETE FROM admin_sessions WHERE admin_user_id = $1', [u.id]);
    await writeAudit(c, { actorType: 'system', actorId: null, action: 'admin_user.password_reset', objectType: 'admin_user', objectId: u.id });
  });
}

export async function adminLogin(db: Db, input: { email: string; password: string; userAgent?: string | null }) {
  const now = Date.now();
  const result = await withTransaction(db, async (c) => {
    const { rows } = await c.query<{ id: string; email: string; password_hash: string; must_change_password: boolean; failed_attempts: number; locked_until: Date | null }>(
      'SELECT id, email::text AS email, password_hash, must_change_password, failed_attempts, locked_until FROM admin_users WHERE email = $1 FOR UPDATE',
      [normEmail(input.email)],
    );
    const u = rows[0];
    if (!u) {
      dummyHash ??= argon2Hash('not-a-real-password', ARGON2_OPTIONS);
      await argon2Verify(await dummyHash, input.password).catch(() => false);
      return { kind: 'wrong' as const };
    }
    if (u.locked_until && u.locked_until.getTime() > now) return { kind: 'locked' as const, until: u.locked_until };
    const ok = await argon2Verify(u.password_hash, input.password).catch(() => false);
    if (!ok) {
      const failures = u.failed_attempts + 1;
      if (failures >= ADMIN_LOGIN_MAX_FAILURES) {
        const until = new Date(now + ADMIN_LOCK_MINUTES * 60_000);
        await c.query('UPDATE admin_users SET failed_attempts = 0, locked_until = $2 WHERE id = $1', [u.id, until]);
        await writeAudit(c, { actorType: 'system', actorId: null, action: 'admin_user.locked', objectType: 'admin_user', objectId: u.id });
        return { kind: 'locked' as const, until };
      }
      await c.query('UPDATE admin_users SET failed_attempts = $2 WHERE id = $1', [u.id, failures]);
      return { kind: 'wrong' as const };
    }
    await c.query('UPDATE admin_users SET failed_attempts = 0, locked_until = NULL WHERE id = $1', [u.id]);
    const token = newAdminSessionToken();
    const sessionId = uuidv7();
    const expiresAt = new Date(now + MAX_MS);
    await c.query(
      'INSERT INTO admin_sessions (id, admin_user_id, token_hash, user_agent, expires_at) VALUES ($1,$2,$3,$4,$5)',
      [sessionId, u.id, sha256Hex(token), input.userAgent?.slice(0, 300) ?? null, expiresAt],
    );
    await c.query(
      `DELETE FROM admin_sessions WHERE admin_user_id = $1 AND (expires_at < now() OR last_seen_at < now() - make_interval(mins => $2))`,
      [u.id, ADMIN_SESSION_IDLE_MINUTES],
    );
    await writeAudit(c, { actorType: 'admin', actorId: u.id, action: 'admin.login', objectType: 'admin_session', objectId: sessionId });
    return { kind: 'ok' as const, token, expiresAt, user: u };
  });

  if (result.kind === 'locked') {
    const wait = Math.max(1, Math.ceil((result.until.getTime() - Date.now()) / 1000));
    throw new ApiError(423, 'account_locked', `Too many wrong passwords. The account is locked for ${ADMIN_LOCK_MINUTES} minutes.`, undefined, { 'Retry-After': String(wait) });
  }
  if (result.kind === 'wrong') throw new ApiError(401, 'unauthorized', 'Email or password is not correct.');
  return {
    token: result.token,
    expires_at: result.expiresAt.toISOString(),
    idle_timeout_minutes: ADMIN_SESSION_IDLE_MINUTES,
    admin: { email: result.user.email, must_change_password: result.user.must_change_password },
  };
}

/** Resolve a session token; null when unknown, expired or idle too long. Refreshes last_seen_at. */
export async function findAdminSession(db: Queryable, token: string): Promise<AdminPrincipal | null> {
  const { rows } = await db.query<{ id: string; user_id: string; email: string; must_change_password: boolean; last_seen_at: Date; expires_at: Date }>(
    `SELECT s.id, u.id AS user_id, u.email::text AS email, u.must_change_password, s.last_seen_at, s.expires_at
     FROM admin_sessions s JOIN admin_users u ON u.id = s.admin_user_id WHERE s.token_hash = $1`,
    [sha256Hex(token)],
  );
  const s = rows[0];
  if (!s) return null;
  const now = Date.now();
  if (s.expires_at.getTime() <= now || now - s.last_seen_at.getTime() > IDLE_MS) {
    await db.query('DELETE FROM admin_sessions WHERE id = $1', [s.id]);
    return null;
  }
  if (now - s.last_seen_at.getTime() > TOUCH_MS) {
    await db.query('UPDATE admin_sessions SET last_seen_at = now() WHERE id = $1', [s.id]);
  }
  return { userId: s.user_id, sessionId: s.id, email: s.email, mustChangePassword: s.must_change_password };
}

export async function adminLogout(db: Queryable, p: AdminPrincipal): Promise<void> {
  await db.query('DELETE FROM admin_sessions WHERE id = $1', [p.sessionId]);
  await writeAudit(db, { actorType: 'admin', actorId: p.userId, action: 'admin.logout', objectType: 'admin_session', objectId: p.sessionId });
}

/** Change the own password. Keeps the current session, ends all others. */
export async function changeAdminPassword(db: Db, p: AdminPrincipal, current: string, next: string): Promise<{ other_sessions_ended: number }> {
  checkPasswordRules(next);
  if (current === next) throw new ApiError(400, 'validation_failed', 'The new password must be different from the current one.');
  const { rows } = await db.query<{ password_hash: string }>('SELECT password_hash FROM admin_users WHERE id = $1', [p.userId]);
  const ok = rows[0] ? await argon2Verify(rows[0].password_hash, current).catch(() => false) : false;
  if (!ok) throw new ApiError(400, 'validation_failed', 'The current password is not correct.');
  const hash = await argon2Hash(next, ARGON2_OPTIONS);
  return withTransaction(db, async (c) => {
    await c.query(
      'UPDATE admin_users SET password_hash = $2, must_change_password = false, password_changed_at = now() WHERE id = $1',
      [p.userId, hash],
    );
    const del = await c.query('DELETE FROM admin_sessions WHERE admin_user_id = $1 AND id <> $2', [p.userId, p.sessionId]);
    await writeAudit(c, { actorType: 'admin', actorId: p.userId, action: 'admin_user.password_change', objectType: 'admin_user', objectId: p.userId,
      detail: { other_sessions_ended: del.rowCount } });
    return { other_sessions_ended: del.rowCount ?? 0 };
  });
}

/** The own active sessions (for "Signed-in devices" in the portal settings). */
export async function listAdminSessions(db: Queryable, p: AdminPrincipal) {
  const { rows } = await db.query<{ id: string; user_agent: string | null; created_at: Date; last_seen_at: Date; expires_at: Date }>(
    `SELECT id, user_agent, created_at, last_seen_at, expires_at FROM admin_sessions
     WHERE admin_user_id = $1 AND expires_at > now() AND last_seen_at > now() - make_interval(mins => $2)
     ORDER BY last_seen_at DESC`,
    [p.userId, ADMIN_SESSION_IDLE_MINUTES],
  );
  return {
    items: rows.map((r) => ({
      id: r.id,
      current: r.id === p.sessionId,
      user_agent: r.user_agent,
      created_at: r.created_at.toISOString(),
      last_seen_at: r.last_seen_at.toISOString(),
      expires_at: r.expires_at.toISOString(),
    })),
  };
}

export async function endAdminSession(db: Queryable, p: AdminPrincipal, sessionId: string | 'others'): Promise<{ ended: number }> {
  const res = sessionId === 'others'
    ? await db.query('DELETE FROM admin_sessions WHERE admin_user_id = $1 AND id <> $2', [p.userId, p.sessionId])
    : await db.query('DELETE FROM admin_sessions WHERE admin_user_id = $1 AND id = $2', [p.userId, sessionId]);
  await writeAudit(db, { actorType: 'admin', actorId: p.userId, action: 'admin.sessions_end', objectType: 'admin_user', objectId: p.userId,
    detail: { ended: res.rowCount, which: sessionId === 'others' ? 'others' : 'one' } });
  return { ended: res.rowCount ?? 0 };
}
