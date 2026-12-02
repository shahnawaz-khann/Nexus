import { ApiErrorCode } from '@nexus/shared';
import type { z } from 'zod';
import { AppError } from './errorHandler.js';

export function parseWithSchema<TOutput>(
  schema: z.ZodType<TOutput, z.ZodTypeDef, unknown>,
  input: unknown,
): TOutput {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new AppError(400, ApiErrorCode.VALIDATION_ERROR, 'Request validation failed', {
      issues: result.error.issues.map((i) => ({
        path: i.path.join('.'),
        message: i.message,
      })),
    });
  }
  return result.data;
}
