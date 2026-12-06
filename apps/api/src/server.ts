import 'dotenv/config';
import { loadEnv } from './config/env.js';
import { logger } from './config/logger.js';
import { DatabaseSchemaError, disconnectPrisma, verifyDatabaseSchema } from './config/db.js';
import { reclaimStaleExecutions } from './engine/recovery/recoveryService.js';
import { createApp } from './app.js';

async function bootstrap(): Promise<void> {
  const env = loadEnv();

  try {
    await verifyDatabaseSchema();
  } catch (err) {
    if (err instanceof DatabaseSchemaError) {
      logger.fatal({ err: err.message }, 'Startup aborted: database migrations have not been applied');
    } else {
      logger.fatal({ err }, 'Startup aborted: unable to verify database connection and schema');
    }
    await disconnectPrisma();
    process.exit(1);
  }

  const app = createApp(env);

  const server = app.listen(env.PORT, () => {
    logger.info({ port: env.PORT, env: env.NODE_ENV }, 'NEXUS API server listening');
    void reclaimStaleExecutions()
      .then((count) => {
        if (count > 0) {
          logger.warn({ reclaimedCount: count }, 'Reclaimed stale workflow executions on boot');
        }
      })
      .catch((err) => {
        logger.error({ err }, 'Initial stale execution recovery failed');
      });
  });

  server.requestTimeout = 35_000;
  server.headersTimeout = 36_000;

  const reaperInterval = setInterval(() => {
    void reclaimStaleExecutions().catch((err) => {
      logger.error({ err }, 'Stale execution reaper failed');
    });
  }, 60_000);
  reaperInterval.unref();

  async function shutdown(signal: string): Promise<void> {
    logger.info({ signal }, 'Graceful shutdown initiated');
    clearInterval(reaperInterval);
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
}

void bootstrap();
