import type { FastifyReply, FastifyRequest } from 'fastify';
import { ADMIN_SESSION_PREFIX, ADMIN_USER_SCOPES, API_KEY_PREFIX, type ApiScope } from '@event-pass/schema/constants';
import { findAdminSession, type AdminPrincipal } from '../services/adminAuth.js';
import { ApiError, errors } from './errors.js';
import { sha256Hex } from './tokens.js';

export interface ApiKeyPrincipal {
  id: string;
  scopes: ApiScope[];
  /** null = all events */
  eventId: string | null;
}

declare module 'fastify' {
  interface FastifyRequest {
    apiKey?: ApiKeyPrincipal;
    /** Set when the caller is a signed-in admin (portal) instead of an API key. */
    admin?: AdminPrincipal;
  }
}

function bearer(req: FastifyRequest): string | null {
  const h = req.headers.authorization;
  if (!h || !h.startsWith('Bearer ')) return null;
  return h.slice(7).trim() || null;
}

/**
 * preHandler for /v1/admin/*: valid, unrevoked API key with the scope (any valid key when no
 * scope is given); if the key is bound to an event, the `:event_id` route param must match it.
 */
export function requireScope(scope?: ApiScope) {
  return async function (req: FastifyRequest, _reply: FastifyReply): Promise<void> {
    const key = bearer(req);
    if (key?.startsWith(ADMIN_SESSION_PREFIX)) {
      // Signed-in admin (portal): fixed scopes, all events, never purge.
      const admin = await requireAdmin(req);
      if (admin.mustChangePassword) {
        throw new ApiError(403, 'password_change_required', 'Please change the first password before you continue.');
      }
      const scopes = [...ADMIN_USER_SCOPES] as ApiScope[];
      if (scope && !scopes.includes(scope)) throw errors.forbidden(`Admins cannot use ${scope} in the portal.`);
      req.apiKey = { id: admin.userId, scopes, eventId: null };
      return;
    }
    if (!key || !key.startsWith(API_KEY_PREFIX)) throw errors.unauthorized();
    const { rows } = await req.server.db.query<{ id: string; scopes: ApiScope[]; event_id: string | null }>(
      'SELECT id, scopes, event_id FROM api_keys WHERE key_hash = $1 AND revoked_at IS NULL',
      [sha256Hex(key)],
    );
    const row = rows[0];
    if (!row) throw errors.unauthorized();
    if (scope && !row.scopes.includes(scope)) throw errors.forbidden(`API key lacks scope ${scope}.`);
    const eventParam = (req.params as { event_id?: string } | undefined)?.event_id;
    if (row.event_id && eventParam && row.event_id !== eventParam) throw errors.forbidden('API key is not valid for this event.');
    req.apiKey = { id: row.id, scopes: row.scopes, eventId: row.event_id };
    // Not awaited: usage tracking must never slow down or fail a request.
    req.server.db.query('UPDATE api_keys SET last_used_at = now() WHERE id = $1', [row.id]).catch(() => undefined);
  };
}

/** Valid admin session (idle and absolute timeouts checked); sets req.admin. */
export async function requireAdmin(req: FastifyRequest): Promise<AdminPrincipal> {
  const token = bearer(req);
  if (!token?.startsWith(ADMIN_SESSION_PREFIX)) throw errors.unauthorized();
  const admin = await findAdminSession(req.server.db, token);
  if (!admin) throw new ApiError(401, 'unauthorized', 'Signed out (no activity for a while, or signed out elsewhere). Please sign in again.');
  req.admin = admin;
  return admin;
}

export function assertUuid(value: string, what = 'id'): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new ApiError(404, 'not_found', `Unknown ${what}.`);
  }
}
