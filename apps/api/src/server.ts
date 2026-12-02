import 'dotenv/config';
import { loadEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { disconnectPrisma } from './config/db.js';
import { createApp } from './app.js';

const env = loadEnv();
const app = createApp(env);

const server = app.listen(env.PORT, () => {
  logger.info({ port: env.PORT, env: env.NODE_ENV }, 'NEXUS API server listening');
});

async function shutdown(signal: string): Promise<void> {
  logger.info({ signal }, 'Graceful shutdown initiated');
  server.close(async () => {
    await disconnectPrisma();
    logger.info('NEXUS API server stopped cleanly');
    process.exit(0);
  });

  // Force exit if connections do not drain within 10 seconds.
  setTimeout(() => {
    logger.error('Forced shutdown after 10s drain timeout');
    process.exit(1);
  }, 10_000).unref();
}

process.on('SIGTERM', () => void shutdown('SIGTERM'));
process.on('SIGINT', () => void shutdown('SIGINT'));
