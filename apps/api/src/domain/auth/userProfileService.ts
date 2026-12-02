import { ApiErrorCode } from '@nexus/shared';
import { getPrismaClient } from '../../config/db.js';
import { AppError } from '../../middleware/errorHandler.js';
import {
  normalizeEmail,
  type AuthProvider,
  type VerifiedIdentity,
  type VerifiedTokenSubject,
} from './authProvider.js';

/**
 * Resolves and persists the UserProfile for a verified JWT subject.
 * Avoids redundant Clerk API calls once a verified profile is persisted in PostgreSQL.
 */
export async function resolveAndSyncUserProfile(
  subject: VerifiedTokenSubject,
  authProvider: AuthProvider,
) {
  const prisma = getPrismaClient();
  const existing = await prisma.userProfile.findUnique({
    where: { clerkUserId: subject.clerkUserId },
  });

  // Fast path: already synced and email-verified in DB, and no newer inline test claims
  if (existing && existing.emailVerified && !subject.email) {
    return existing;
  }

  let identity: VerifiedIdentity;
  if (subject.email !== undefined) {
    identity = {
      clerkUserId: subject.clerkUserId,
      email: normalizeEmail(subject.email),
      emailVerified: subject.emailVerified ?? false,
      name: subject.name ?? (subject.email.split('@')[0] || 'User'),
    };
  } else if (authProvider.fetchRemoteProfile) {
    identity = await authProvider.fetchRemoteProfile(subject.clerkUserId);
  } else {
    throw new AppError(
      403,
      ApiErrorCode.FORBIDDEN,
      'Unable to resolve verified user profile from identity provider',
    );
  }

  return prisma.userProfile.upsert({
    where: { clerkUserId: identity.clerkUserId },
    update: {
      email: identity.email,
      emailVerified: identity.emailVerified,
      name: identity.name,
    },
    create: {
      clerkUserId: identity.clerkUserId,
      email: identity.email,
      emailVerified: identity.emailVerified,
      name: identity.name,
    },
  });
}
