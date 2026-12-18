/**
 * Admin portal sign-in (email + password) and the signed-in admin's own account.
 * Bearer token `eas_...` from /v1/admin/auth/login. See services/adminAuth.ts.
 */
import type { FastifyInstance } from 'fastify';
import { z } from 'zod';
import { assertUuid, requireAdmin } from '../lib/auth.js';
import {
  adminLogin,
  adminLogout,
  changeAdminPassword,
  endAdminSession,
  listAdminSessions,
} from '../services/adminAuth.js';
import { senderLimits } from '../lib/rateLimit.js';
import { ADMIN_SESSION_IDLE_MINUTES } from '@event-pass/schema/constants';

const MINUTE = 60_000;

export async function adminAuthRoutes(app: FastifyInstance): Promise<void> {
  const auth = { preHandler: async (req: import('fastify').FastifyRequest) => void (await requireAdmin(req)) };

  app.post('/v1/admin/auth/login', async (req) => {
    // Per-IP limit on top of the per-account lockout.
    app.rateLimiter.enforce(senderLimits(req, 'admin-login', 10, MINUTE));
    const body = z.object({ email: z.string().max(320), password: z.string().max(200) }).parse(req.body);
    return adminLogin(app.db, { ...body, userAgent: req.headers['user-agent'] ?? null });
  });

  app.post('/v1/admin/auth/logout', auth, async (req, reply) => {
    await adminLogout(app.db, req.admin!);
    return reply.code(204).send();
  });

  // Allowed while the first password still has to be changed (the portal needs it to know).
  app.get('/v1/admin/auth/session', auth, async (req) => ({
    email: req.admin!.email,
    must_change_password: req.admin!.mustChangePassword,
    idle_timeout_minutes: ADMIN_SESSION_IDLE_MINUTES,
  }));

  app.post('/v1/admin/auth/password', auth, async (req) => {
    app.rateLimiter.enforce([{ key: `admin-password:${req.admin!.userId}`, limit: 10, windowMs: MINUTE }]);
    const body = z.object({ current_password: z.string().max(200), new_password: z.string().max(200) }).parse(req.body);
    return changeAdminPassword(app.db, req.admin!, body.current_password, body.new_password);
  });

  app.get('/v1/admin/auth/sessions', auth, async (req) => listAdminSessions(app.db, req.admin!));

  app.post('/v1/admin/auth/sessions/end-others', auth, async (req) => endAdminSession(app.db, req.admin!, 'others'));

  app.delete<{ Params: { session_id: string } }>('/v1/admin/auth/sessions/:session_id', auth, async (req) => {
    assertUuid(req.params.session_id, 'session');
    return endAdminSession(app.db, req.admin!, req.params.session_id);
  });
}
