import { createClerkClient, verifyToken } from '@clerk/backend';
import { ApiErrorCode } from '@nexus/shared';
import type { Env } from '../../config/env.js';
import { AppError } from '../../middleware/errorHandler.js';

export interface VerifiedIdentity {
  clerkUserId: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

export interface VerifiedTokenSubject {
  clerkUserId: string;
  email?: string;
  emailVerified?: boolean;
  name?: string;
}

export interface AuthProvider {
  verifyBearerToken(token: string): Promise<VerifiedTokenSubject>;
  fetchRemoteProfile?(clerkUserId: string): Promise<VerifiedIdentity>;
}

export function normalizeEmail(email: string): string {
  return email.trim().toLowerCase();
}

export class ClerkAuthProvider implements AuthProvider {
  private readonly clerkClient;
  private readonly authorizedParties?: string[];
  private readonly jwtKey?: string;

  constructor(
    private readonly secretKey: string,
    options?: { authorizedParties?: string[]; jwtKey?: string },
  ) {
    this.clerkClient = createClerkClient({ secretKey });
    this.authorizedParties = options?.authorizedParties;
    this.jwtKey = options?.jwtKey;
  }

  async verifyBearerToken(token: string): Promise<VerifiedTokenSubject> {
    try {
      const payload = await verifyToken(token, {
        secretKey: this.secretKey,
        ...(this.jwtKey ? { jwtKey: this.jwtKey } : {}),
        ...(this.authorizedParties && this.authorizedParties.length > 0
          ? { authorizedParties: this.authorizedParties }
          : {}),
      });
      if (!payload.sub) {
        throw new AppError(401, ApiErrorCode.UNAUTHORIZED, 'Invalid authentication token');
      }
      return {
        clerkUserId: payload.sub,
      };
    } catch (err) {
      if (err instanceof AppError) throw err;
      throw new AppError(401, ApiErrorCode.UNAUTHORIZED, 'Authentication token verification failed');
    }
  }

  async fetchRemoteProfile(clerkUserId: string): Promise<VerifiedIdentity> {
    let user: Awaited<ReturnType<typeof this.clerkClient.users.getUser>>;
    try {
      user = await this.clerkClient.users.getUser(clerkUserId);
    } catch (err) {
      const status =
        typeof err === 'object' && err !== null && 'status' in err
          ? (err as { status?: unknown }).status
          : undefined;
      if (status === 404) {
        throw new AppError(
          401,
          ApiErrorCode.UNAUTHORIZED,
          'Authenticated user account no longer exists in identity provider',
        );
      }
      throw new AppError(
        503,
        ApiErrorCode.SERVICE_UNAVAILABLE,
        'Identity provider is temporarily unavailable',
      );
    }
    const primaryEmail = user.emailAddresses.find(
      (e) => e.id === user.primaryEmailAddressId,
    ) ?? user.emailAddresses[0];

    if (!primaryEmail?.emailAddress) {
      throw new AppError(
        403,
        ApiErrorCode.FORBIDDEN,
        'Authenticated account does not have a primary email address',
      );
    }

    const email = normalizeEmail(primaryEmail.emailAddress);
    const emailVerified = primaryEmail.verification?.status === 'verified';
    const fullName = [user.firstName, user.lastName].filter(Boolean).join(' ').trim();
    const name = fullName || user.username || email.split('@')[0] || 'User';

    return {
      clerkUserId,
      email,
      emailVerified,
      name,
    };
  }
}

/**
 * Deterministic test-only AuthProvider.
 * Token format: `test:<clerkUserId>:<email>:<name>[:unverified]`
 * Strictly restricted to NODE_ENV === 'test'.
 */
class TestAuthProvider implements AuthProvider {
  async verifyBearerToken(token: string): Promise<VerifiedTokenSubject> {
    if (process.env.NODE_ENV !== 'test') {
      throw new AppError(500, ApiErrorCode.INTERNAL_ERROR, 'Test auth provider is disabled');
    }
    const parts = token.split(':');
    if (parts.length < 3 || parts[0] !== 'test' || !parts[1] || !parts[2]) {
      throw new AppError(401, ApiErrorCode.UNAUTHORIZED, 'Invalid test bearer token');
    }
    if (parts[2] === 'missing') {
      throw new AppError(
        403,
        ApiErrorCode.FORBIDDEN,
        'Authenticated account does not have a primary email address',
      );
    }
    const email = normalizeEmail(parts[2]);
    const name =
      parts[3] && parts[3].trim().length > 0 ? parts[3].trim() : email.split('@')[0] ?? 'Test User';
    const emailVerified = parts[4] !== 'unverified';

    return {
      clerkUserId: parts[1],
      email,
      emailVerified,
      name,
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
  const authorizedParties = env.CLERK_AUTHORIZED_PARTIES
    ?.split(',')
    .map((p) => p.trim())
    .filter(Boolean);
  const jwtKey = env.CLERK_JWT_KEY?.trim().replace(/\\n/g, '\n') || undefined;
  return new ClerkAuthProvider(env.CLERK_SECRET_KEY, {
    ...(authorizedParties && authorizedParties.length > 0 ? { authorizedParties } : {}),
    ...(jwtKey ? { jwtKey } : {}),
  });
}
