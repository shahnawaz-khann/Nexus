import { getPrismaClient } from '../../config/db.js';
import type { VerifiedIdentity } from './authProvider.js';

export async function upsertUserProfile(identity: VerifiedIdentity) {
  const prisma = getPrismaClient();
  return prisma.userProfile.upsert({
    where: { clerkUserId: identity.clerkUserId },
    update: {
      email: identity.email,
      name: identity.name,
    },
    create: {
      clerkUserId: identity.clerkUserId,
      email: identity.email,
      name: identity.name,
    },
  });
}
