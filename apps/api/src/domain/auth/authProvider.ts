import { verifyToken } from '@clerk/backend';
import { ApiErrorCode } from '@nexus/shared';
import type { Env } from '../../config/env.js';
import { AppError } from '../../middleware/errorHandler.js';

export interface VerifiedIdentity {
  clerkUserId: string;
  email: string;
  name: string;
}

export interface AuthProvider {
  verifyBearerToken(token: string): Promise<VerifiedIdentity>;
}

class ClerkAuthProvider implements AuthProvider {
  constructor(private readonly secretKey: string) {}

  async verifyBearerToken(token: string): Promise<VerifiedIdentity> {
    try {
      const payload = await verifyToken(token, { secretKey: this.secretKey });
      if (!payload.sub) {
        throw new AppError(401, ApiErrorCode.UNAUTHORIZED, 'Invalid authentication token');
      }
      const email =
        typeof payload.email === 'string'
          ? payload.email
          : `${payload.sub}@clerk.local`;
      const name =
        typeof payload.name === 'string' && payload.name.trim().length > 0
          ? payload.name
          : email.split('@')[0] ?? 'User';

      return {
        clerkUserId: payload.sub,
        email,
        name,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(401, ApiErrorCode.UNAUTHORIZED, 'Authentication token verification failed');
    }
  }
}

/**
 * Deterministic test-only AuthProvider.
 * Token format: `test:<clerkUserId>:<email>:<name>`
 * Strictly restricted to NODE_ENV === 'test'.
 */
class TestAuthProvider implements AuthProvider {
  async verifyBearerToken(token: string): Promise<VerifiedIdentity> {
    if (process.env.NODE_ENV !== 'test') {
      throw new AppError(500, ApiErrorCode.INTERNAL_ERROR, 'Test auth provider is disabled');
    }
    const parts = token.split(':');
    if (parts.length < 3 || parts[0] !== 'test' || !parts[1] || !parts[2]) {
      throw new AppError(401, ApiErrorCode.UNAUTHORIZED, 'Invalid test bearer token');
    }
    return {
      clerkUserId: parts[1],
      email: parts[2],
      name: parts[3] && parts[3].trim().length > 0 ? parts[3] : parts[2].split('@')[0] ?? 'Test User',
    };
  }
}

export function createAuthProvider(env: Env): AuthProvider {
  if (env.AUTH_PROVIDER === 'test') {
    if (env.NODE_ENV !== 'test') {
      throw new Error('SECURITY VIOLATION: AUTH_PROVIDER=test is only permitted when NODE_ENV=test');
    }
    return new TestAuthProvider();
  }

  if (!env.CLERK_SECRET_KEY) {
    throw new Error('CLERK_SECRET_KEY is required when AUTH_PROVIDER=clerk');
  }
  return new ClerkAuthProvider(env.CLERK_SECRET_KEY);
}
