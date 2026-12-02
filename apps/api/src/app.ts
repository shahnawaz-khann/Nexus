import express from 'express';
import cors from 'cors';
import helmet from 'helmet';
import rateLimit from 'express-rate-limit';
import { ApiErrorCode } from '@nexus/shared';
import type { Env } from './config/env.js';
import { getPrismaClient } from './config/db.js';
import { createAuthProvider } from './domain/auth/authProvider.js';
import { createLLMProvider } from './engine/intent/llmProvider.js';
import { correlationIdMiddleware } from './middleware/correlationId.js';
import { errorHandler } from './middleware/errorHandler.js';
import { createV1Router } from './routes/v1.js';

export function createApp(env: Env): express.Express {
  const app = express();
  app.set('trust proxy', env.TRUST_PROXY_HOPS);

  app.use(helmet());
  app.use(
    cors({
      origin: env.CORS_ORIGIN.split(',').map((o) => o.trim()),
      credentials: false,
      methods: ['GET', 'POST', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: [
        'Content-Type',
        'Authorization',
        'X-Organization-Id',
        'X-Workspace-Id',
        'X-Correlation-Id',
        'Idempotency-Key',
      ],
    }),
  );
  app.use(express.json({ limit: '100kb' }));
  app.use(correlationIdMiddleware);
  app.use(
    rateLimit({
      windowMs: 60_000,
      max: 120,
      standardHeaders: true,
      legacyHeaders: false,
    }),
  );

  app.get('/api/v1/health', async (req, res) => {
    try {
      const prisma = getPrismaClient();
      await prisma.$queryRaw`SELECT 1`;
      res.status(200).json({
        success: true,
        data: {
          status: 'healthy',
          database: 'connected',
          environment: env.NODE_ENV,
          timestamp: new Date().toISOString(),
        },
      });
    } catch {
      res.status(503).json({
        success: false,
        error: {
          code: ApiErrorCode.SERVICE_UNAVAILABLE,
          message: 'Database health check failed',
        },
        correlationId: req.correlationId,
      });
    }
  });

  const authProvider = createAuthProvider(env);
  const llmProvider = createLLMProvider(env);
  app.use('/api/v1', createV1Router(authProvider, llmProvider));

  app.use((req, res) => {
    res.status(404).json({
      success: false,
      error: {
        code: ApiErrorCode.NOT_FOUND,
        message: `Route ${req.method} ${req.path} not found`,
      },
      correlationId: req.correlationId,
    });
  });

  app.use(errorHandler);
  return app;
}
