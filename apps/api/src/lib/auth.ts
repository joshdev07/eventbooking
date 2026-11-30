import type { FastifyReply, FastifyRequest } from 'fastify';
import { API_KEY_PREFIX, type ApiScope } from '@event-pass/schema/constants';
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
  }
}

function bearer(req: FastifyRequest): string | null {
  const h = req.headers.authorization;
  if (!h || !h.startsWith('Bearer ')) return null;
  return h.slice(7).trim() || null;
}

/**
 * preHandler for /v1/admin/*: valid, unrevoked API key with the scope; if the key is bound to
 * an event, the `:event_id` route param must match it.
 */
export function requireScope(scope: ApiScope) {
  return async function (req: FastifyRequest, _reply: FastifyReply): Promise<void> {
    const key = bearer(req);
    if (!key || !key.startsWith(API_KEY_PREFIX)) throw errors.unauthorized();
    const { rows } = await req.server.db.query<{ id: string; scopes: ApiScope[]; event_id: string | null }>(
      'SELECT id, scopes, event_id FROM api_keys WHERE key_hash = $1 AND revoked_at IS NULL',
      [sha256Hex(key)],
    );
    const row = rows[0];
    if (!row) throw errors.unauthorized();
    if (!row.scopes.includes(scope)) throw errors.forbidden(`API key lacks scope ${scope}.`);
    const eventParam = (req.params as { event_id?: string } | undefined)?.event_id;
    if (row.event_id && eventParam && row.event_id !== eventParam) throw errors.forbidden('API key is not valid for this event.');
    req.apiKey = { id: row.id, scopes: row.scopes, eventId: row.event_id };
    // Not awaited: usage tracking must never slow down or fail a request.
    req.server.db.query('UPDATE api_keys SET last_used_at = now() WHERE id = $1', [row.id]).catch(() => undefined);
  };
}

export function assertUuid(value: string, what = 'id'): void {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(value)) {
    throw new ApiError(404, 'not_found', `Unknown ${what}.`);
  }
}
