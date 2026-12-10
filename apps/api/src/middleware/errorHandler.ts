import type { NextFunction, Request, Response } from 'express';
import { ApiErrorCode } from '@nexus/shared';
import { logger } from '../config/logger.js';

export class AppError extends Error {
  public readonly statusCode: number;
  public readonly code: string;
  public readonly details?: unknown;

  constructor(statusCode: number, code: string, message: string, details?: unknown) {
    super(message);
    this.name = 'AppError';
    this.statusCode = statusCode;
    this.code = code;
    this.details = details;
  }
}

export function errorHandler(
  err: unknown,
  req: Request,
  res: Response,
  _next: NextFunction,
): void {
  if (err instanceof AppError) {
    if (err.statusCode === 401 || err.statusCode === 403 || err.statusCode === 409) {
      logger.warn(
        {
          statusCode: err.statusCode,
          code: err.code,
          correlationId: req.correlationId,
          method: req.method,
          path: req.path,
        },
        'Authentication or conflict error response',
      );
    }
    res.status(err.statusCode).json({
      success: false,
      error: {
        code: err.code,
        message: err.message,
        ...(err.details !== undefined ? { details: err.details } : {}),
      },
      correlationId: req.correlationId,
    });
    return;
  }

  logger.error(
    { err, correlationId: req.correlationId, method: req.method, path: req.path },
    'Unhandled application error',
  );

  res.status(500).json({
    success: false,
    error: {
      code: ApiErrorCode.INTERNAL_ERROR,
      message: 'An unexpected internal error occurred',
    },
    correlationId: req.correlationId,
  });
}
