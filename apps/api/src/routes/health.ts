import type { FastifyInstance } from 'fastify';
import type { Health } from '@event-pass/schema';

export async function healthRoutes(app: FastifyInstance): Promise<void> {
  app.get('/v1/health', async (_req, reply) => {
    let db: Health['db'] = 'ok';
    try {
      await app.db.query('SELECT 1');
    } catch (err) {
      app.log.error({ err }, 'health: database check failed');
      db = 'error';
    }
    const body: Health = { status: db === 'ok' ? 'ok' : 'degraded', db, version: app.config.version };
    reply.header('Cache-Control', 'no-store');
    return reply.code(db === 'ok' ? 200 : 503).send(body);
  });
}
