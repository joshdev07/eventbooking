import { buildApp } from './app.js';
import { loadConfig } from './config.js';
import { createPool } from './db.js';
import { bootstrapAdmin } from './services/adminAuth.js';

const config = loadConfig();
const db = createPool(config.databaseUrl);
const app = await buildApp({ config, db });
await bootstrapAdmin(db, config.bootstrapAdmin.email, config.bootstrapAdmin.password, (m) => app.log.info(m)).catch((err: Error) =>
  app.log.error({ err }, 'could not create the first admin'));

const shutdown = async (signal: string) => {
  app.log.info({ signal }, 'shutting down');
  await app.close();
  await db.end();
  process.exit(0);
};
process.on('SIGINT', () => void shutdown('SIGINT'));
process.on('SIGTERM', () => void shutdown('SIGTERM'));

try {
  await app.listen({ port: config.port, host: config.host });
} catch (err) {
  app.log.error({ err }, 'failed to start');
  process.exit(1);
}
