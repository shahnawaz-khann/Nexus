import 'dotenv/config';
import { createClerkClient } from '@clerk/backend';
import { disconnectPrisma, getPrismaClient } from '../config/db.js';
import { normalizeEmail } from '../domain/auth/authProvider.js';
import { migrateProfileClerkIdentity } from '../domain/auth/userProfileService.js';

interface CliArgs {
  profileId: string;
  oldClerkId: string;
  newClerkId: string;
  execute: boolean;
}

function parseArgs(argv: string[]): CliArgs {
  let profileId = '';
  let oldClerkId = '';
  let newClerkId = '';
  let execute = false;

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    if (arg === '--profile-id' && argv[i + 1]) {
      profileId = argv[++i]!.trim();
    } else if (arg === '--old-clerk-id' && argv[i + 1]) {
      oldClerkId = argv[++i]!.trim();
    } else if (arg === '--new-clerk-id' && argv[i + 1]) {
      newClerkId = argv[++i]!.trim();
    } else if (arg === '--execute') {
      execute = true;
    }
  }

  if (!profileId || !oldClerkId || !newClerkId) {
    throw new Error(
      'Usage: tsx src/scripts/repairClerkIdentity.ts --profile-id <uuid> --old-clerk-id <id> --new-clerk-id <id> [--execute]',
    );
  }

  return { profileId, oldClerkId, newClerkId, execute };
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const clerkSecretKey = process.env.CLERK_SECRET_KEY?.trim();
  if (!clerkSecretKey) {
    throw new Error('CLERK_SECRET_KEY is required to verify Clerk Production identity');
  }

  const prisma = getPrismaClient();
  const clerk = createClerkClient({ secretKey: clerkSecretKey });

  const newClerkUser = await clerk.users.getUser(args.newClerkId);
  const newPrimaryEmail =
    newClerkUser.emailAddresses.find((e) => e.id === newClerkUser.primaryEmailAddressId) ??
    newClerkUser.emailAddresses[0];

  if (!newPrimaryEmail?.emailAddress) {
    throw new Error(`New Clerk user ${args.newClerkId} has no primary email address`);
  }
  const newEmail = normalizeEmail(newPrimaryEmail.emailAddress);
  const newEmailVerified = newPrimaryEmail.verification?.status === 'verified';
  if (!newEmailVerified) {
    throw new Error(`New Clerk user ${args.newClerkId} email is not verified in Clerk`);
  }

  let oldClerkUserStatus = 'NOT_FOUND_OR_DELETED';
  let oldClerkVerifiedEmailMismatch = false;
  try {
    const oldClerkUser = await clerk.users.getUser(args.oldClerkId);
    const oldPrimaryEmail =
      oldClerkUser.emailAddresses.find((e) => e.id === oldClerkUser.primaryEmailAddressId) ??
      oldClerkUser.emailAddresses[0];
    const oldEmail = oldPrimaryEmail?.emailAddress
      ? normalizeEmail(oldPrimaryEmail.emailAddress)
      : null;
    const oldVerified = oldPrimaryEmail?.verification?.status === 'verified';
    if (oldEmail && oldVerified && oldEmail !== newEmail) {
      oldClerkVerifiedEmailMismatch = true;
    }
    oldClerkUserStatus = `EXISTS (email=${oldEmail ?? 'none'}, verified=${String(oldVerified)})`;
  } catch (err) {
    const status =
      typeof err === 'object' && err !== null && 'status' in err
        ? (err as { status?: unknown }).status
        : undefined;
    if (status !== 404) {
      throw err;
    }
  }

  if (oldClerkVerifiedEmailMismatch) {
    throw new Error(
      `Ownership verification failed: old Clerk user ${args.oldClerkId} has a different verified email than ${args.newClerkId}`,
    );
  }

  const profile = await prisma.userProfile.findUnique({
    where: { id: args.profileId },
    include: {
      memberships: {
        include: {
          organization: {
            include: {
              workspaces: { select: { id: true, name: true, slug: true } },
            },
          },
        },
      },
    },
  });

  if (!profile) {
    throw new Error(`UserProfile ${args.profileId} not found in database`);
  }

  const existingNewRow = await prisma.userProfile.findUnique({
    where: { clerkUserId: args.newClerkId },
  });

  console.log(
    JSON.stringify(
      {
        mode: args.execute ? 'EXECUTE' : 'DRY_RUN',
        clerkVerification: {
          newClerkId: args.newClerkId,
          newEmail,
          newEmailVerified,
          oldClerkId: args.oldClerkId,
          oldClerkUserStatus,
        },
        databaseState: {
          profileId: profile.id,
          currentClerkUserId: profile.clerkUserId,
          email: profile.email,
          emailVerified: profile.emailVerified,
          existingNewClerkRowId: existingNewRow?.id ?? null,
          organizations: profile.memberships.map((m) => ({
            orgId: m.organization.id,
            orgName: m.organization.name,
            orgSlug: m.organization.slug,
            role: m.role,
            workspaces: m.organization.workspaces,
          })),
        },
      },
      null,
      2,
    ),
  );

  if (!args.execute) {
    console.log('Dry-run complete. Re-run with --execute to apply guarded identity migration.');
    return;
  }

  const updated = await migrateProfileClerkIdentity({
    profileId: args.profileId,
    expectedOldClerkUserId: args.oldClerkId,
    newClerkUserId: args.newClerkId,
    verifiedEmail: newEmail,
  });

  const verifiedAfter = await prisma.userProfile.findUnique({
    where: { id: updated.id },
  });

  console.log(
    JSON.stringify(
      {
        migrated: true,
        verifiedAfter: {
          id: verifiedAfter?.id,
          clerkUserId: verifiedAfter?.clerkUserId,
          email: verifiedAfter?.email,
          emailVerified: verifiedAfter?.emailVerified,
          updatedAt: verifiedAfter?.updatedAt,
        },
      },
      null,
      2,
    ),
  );
}

main()
  .catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exitCode = 1;
  })
  .finally(async () => {
    await disconnectPrisma();
  });
