import { Prisma, type UserProfile } from '@prisma/client';
import { ApiErrorCode } from '@nexus/shared';
import { getPrismaClient } from '../../config/db.js';
import { logger } from '../../config/logger.js';
import { AppError } from '../../middleware/errorHandler.js';
import {
  normalizeEmail,
  type AuthProvider,
  type VerifiedIdentity,
  type VerifiedTokenSubject,
} from './authProvider.js';

const inFlightSyncs = new Map<string, Promise<UserProfile>>();

function isEmailUniqueConstraintError(err: unknown): boolean {
  if (!(err instanceof Prisma.PrismaClientKnownRequestError) || err.code !== 'P2002') {
    return false;
  }
  const target = err.meta?.target;
  if (Array.isArray(target)) {
    return target.includes('email');
  }
  if (typeof target === 'string') {
    return target.includes('email');
  }
  return false;
}

function buildEmailConflictError(): AppError {
  return new AppError(
    409,
    ApiErrorCode.CONFLICT,
    'An account with this email address is already registered to a different user identity.',
  );
}

async function resolveIdentity(
  subject: VerifiedTokenSubject,
  authProvider: AuthProvider,
): Promise<VerifiedIdentity> {
  if (subject.email !== undefined) {
    return {
      clerkUserId: subject.clerkUserId,
      email: normalizeEmail(subject.email),
      emailVerified: subject.emailVerified ?? false,
      name: subject.name ?? (subject.email.split('@')[0] || 'User'),
    };
  }

  if (authProvider.fetchRemoteProfile) {
    const remote = await authProvider.fetchRemoteProfile(subject.clerkUserId);
    return {
      ...remote,
      email: normalizeEmail(remote.email),
    };
  }

  throw new AppError(
    403,
    ApiErrorCode.FORBIDDEN,
    'Unable to resolve verified user profile from identity provider',
  );
}

async function syncUserProfileInternal(
  subject: VerifiedTokenSubject,
  authProvider: AuthProvider,
): Promise<UserProfile> {
  const prisma = getPrismaClient();
  const existing = await prisma.userProfile.findUnique({
    where: { clerkUserId: subject.clerkUserId },
  });

  // Fast path: already synced and email-verified in DB, and no newer inline test claims
  if (existing && existing.emailVerified && !subject.email) {
    return existing;
  }

  const identity = await resolveIdentity(subject, authProvider);

  // Check if another UserProfile already owns this email before writing.
  // Never overwrite or transfer ownership of another user's profile by email.
  const emailOwner = await prisma.userProfile.findFirst({
    where: {
      email: {
        equals: identity.email,
        mode: 'insensitive',
      },
    },
  });

  if (emailOwner && emailOwner.clerkUserId !== identity.clerkUserId) {
    logger.warn(
      {
        clerkUserId: identity.clerkUserId,
        conflictingUserId: emailOwner.id,
      },
      'Rejected UserProfile sync: email is already associated with a different Clerk user',
    );
    throw buildEmailConflictError();
  }

  if (existing) {
    if (
      existing.email === identity.email &&
      existing.emailVerified === identity.emailVerified &&
      existing.name === identity.name
    ) {
      return existing;
    }

    try {
      return await prisma.userProfile.update({
        where: { clerkUserId: identity.clerkUserId },
        data: {
          email: identity.email,
          emailVerified: identity.emailVerified,
          name: identity.name,
        },
      });
    } catch (err) {
      if (isEmailUniqueConstraintError(err)) {
        logger.warn(
          { clerkUserId: identity.clerkUserId },
          'UserProfile email update conflicted with another profile',
        );
        throw buildEmailConflictError();
      }
      throw err;
    }
  }

  try {
    return await prisma.userProfile.create({
      data: {
        clerkUserId: identity.clerkUserId,
        email: identity.email,
        emailVerified: identity.emailVerified,
        name: identity.name,
      },
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      // Handle concurrent creation for the same clerkUserId across processes/requests
      const concurrentlyCreated = await prisma.userProfile.findUnique({
        where: { clerkUserId: identity.clerkUserId },
      });
      if (concurrentlyCreated) {
        return concurrentlyCreated;
      }

      // Otherwise another Clerk user concurrently claimed or already owns this email
      const conflictingOwner = await prisma.userProfile.findFirst({
        where: {
          email: {
            equals: identity.email,
            mode: 'insensitive',
          },
        },
      });
      if (conflictingOwner && conflictingOwner.clerkUserId !== identity.clerkUserId) {
        logger.warn(
          {
            clerkUserId: identity.clerkUserId,
            conflictingUserId: conflictingOwner.id,
          },
          'Rejected concurrent UserProfile creation: email belongs to another Clerk user',
        );
        throw buildEmailConflictError();
      }
    }
    throw err;
  }
}

/**
 * Resolves and persists the UserProfile for a verified JWT subject.
 * Deduplicates concurrent syncs for the same identity and rejects cross-account
 * email collisions with 409 CONFLICT instead of crashing with P2002 or overwriting
 * another user's profile.
 */
export async function resolveAndSyncUserProfile(
  subject: VerifiedTokenSubject,
  authProvider: AuthProvider,
): Promise<UserProfile> {
  const dedupeKey = `${subject.clerkUserId}:${subject.email ?? ''}:${String(subject.emailVerified ?? '')}:${subject.name ?? ''}`;
  const existingFlight = inFlightSyncs.get(dedupeKey);
  if (existingFlight) {
    return existingFlight;
  }

  const syncPromise = syncUserProfileInternal(subject, authProvider).finally(() => {
    inFlightSyncs.delete(dedupeKey);
  });
  inFlightSyncs.set(dedupeKey, syncPromise);
  return syncPromise;
}
