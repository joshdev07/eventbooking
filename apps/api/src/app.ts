import Fastify, { type FastifyInstance, type FastifyServerOptions } from 'fastify';
import cors from '@fastify/cors';
import { ZodError } from 'zod';
import type { ErrorBody } from '@event-pass/schema';
import type { Config } from './config.js';
import type { Db } from './db.js';
import { ApiError } from './lib/errors.js';
import { uuidv7 } from './lib/ids.js';
import { RateLimiter } from './lib/rateLimit.js';
import { adminRoutes } from './routes/admin.js';
import { adminAuthRoutes } from './routes/adminAuth.js';
import { healthRoutes } from './routes/health.js';
import { publicRoutes } from './routes/public.js';
import { staffRoutes } from './routes/staff.js';
import { wellKnownRoutes } from './routes/wellKnown.js';

declare module 'fastify' {
  interface FastifyInstance {
    config: Config;
    db: Db;
    rateLimiter: RateLimiter;
    /** Every registered route (method + url), used by the OpenAPI contract test. */
    routeList: { method: string; url: string }[];
  }
}

export interface BuildOptions {
  config: Config;
  db: Db;
  logger?: FastifyServerOptions['logger'];
}

/**
 * Logs must contain no personal data and no tokens (briefing 8.3, 4.3).
 * URLs with tokens in the path are reduced; auth headers and bodies are never logged.
 */
export function redactUrl(url: string): string {
  return url
    .replace(/\/(i|t|invites)\/[0-9A-Za-z]{8,}/g, (_m, seg: string) => `/${seg}/:token`)
    .replace(/([?&](?:q|email|token|code)=)[^&]*/gi, '$1***');
}

export async function buildApp({ config, db, logger }: BuildOptions): Promise<FastifyInstance> {
  const app = Fastify({
    trustProxy: config.trustProxy,
    genReqId: () => uuidv7(),
    requestIdHeader: false,
    bodyLimit: 10 * 1024 * 1024, // CSV import
    logger: logger ?? {
      level: config.logLevel,
      redact: {
        paths: ['req.headers.authorization', 'req.headers["x-invite-token"]', 'req.headers.cookie'],
        remove: true,
      },
      serializers: {
        req: (req) => ({ method: req.method, url: redactUrl(req.url), request_id: req.id }),
        res: (res) => ({ statusCode: res.statusCode }),
      },
    },
  });

  app.decorate('config', config);
  app.decorate('db', db);
  app.decorate('rateLimiter', new RateLimiter());
  const routeList: { method: string; url: string }[] = [];
  app.decorate('routeList', routeList);
  app.addHook('onRoute', (r) => {
    for (const method of [r.method].flat()) if (method !== 'HEAD') routeList.push({ method, url: r.url });
  });

  await app.register(cors, {
    origin: config.corsOrigins.length > 0 ? config.corsOrigins : false,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
    allowedHeaders: ['Content-Type', 'Authorization', 'X-Invite-Token'],
    maxAge: 600,
  });

  // Secure headers (4.5, 4.10). HSTS is also set by Caddy; harmless twice.
  app.addHook('onSend', async (req, reply) => {
    reply.header('X-Request-Id', req.id);
    reply.header('X-Content-Type-Options', 'nosniff');
    reply.header('Referrer-Policy', 'no-referrer');
    reply.header('X-Frame-Options', 'DENY');
    reply.header('Cross-Origin-Resource-Policy', 'same-site');
    if (config.env === 'production') {
      reply.header('Strict-Transport-Security', 'max-age=31536000; includeSubDomains');
    }
    if (req.url.startsWith('/v1/staff') || req.url.startsWith('/v1/admin')) {
      reply.header('Cache-Control', 'no-store');
    }
  });

  app.setErrorHandler((err, req, reply) => {
    const requestId = String(req.id);
    let status = 500;
    let body: ErrorBody;

    if (err instanceof ApiError) {
      status = err.status;
      if (err.headers) reply.headers(err.headers);
      body = { error: { code: err.code, message: err.message, request_id: requestId, details: err.details } };
    } else if (err instanceof ZodError) {
      status = 400;
      body = {
        error: {
          code: 'validation_failed',
          message: 'The request is not valid.',
          request_id: requestId,
          details: err.issues.map((i) => ({ path: i.path.join('.'), message: i.message })),
        },
      };
    } else if ((err as { code?: string }).code === '22P02' || (err as { code?: string }).code === '22007' || (err as { code?: string }).code === '22008') {
      // PostgreSQL rejected a malformed value (uuid, date, timestamp) that slipped past validation.
      status = 400;
      body = { error: { code: 'validation_failed', message: 'The request is not valid.', request_id: requestId } };
    } else if (typeof (err as { statusCode?: number }).statusCode === 'number' && (err as { statusCode: number }).statusCode < 500) {
      const statusCode = (err as { statusCode: number }).statusCode;
      status = statusCode;
      const code = statusCode === 429 ? 'rate_limited' : statusCode === 404 ? 'not_found' : 'validation_failed';
      body = { error: { code, message: statusCode === 429 ? 'Too many requests.' : 'The request is not valid.', request_id: requestId } };
    } else {
      req.log.error({ err }, 'unhandled error');
      body = { error: { code: 'internal_error', message: 'Something went wrong.', request_id: requestId } };
    }
    return reply.code(status).send(body);
  });

  app.setNotFoundHandler((req, reply) => {
    const body: ErrorBody = { error: { code: 'not_found', message: 'Not found.', request_id: String(req.id) } };
    return reply.code(404).send(body);
  });

  await app.register(healthRoutes);
  await app.register(wellKnownRoutes);
  await app.register(publicRoutes);
  await app.register(adminRoutes);
  await app.register(adminAuthRoutes);
  await app.register(staffRoutes);

  return app;
}
