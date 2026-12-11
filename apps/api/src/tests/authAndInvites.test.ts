import { ApiErrorCode, OrgRole } from '@nexus/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { disconnectPrisma, getPrismaClient } from '../config/db.js';
import { loadEnv } from '../config/env.js';
import type { AuthProvider } from '../domain/auth/authProvider.js';
import {
  migrateProfileClerkIdentity,
  resolveAndSyncUserProfile,
} from '../domain/auth/userProfileService.js';
import { AppError } from '../middleware/errorHandler.js';

const testDbUrl =
  process.env.TEST_DATABASE_URL ??
  'postgresql://nexus:nexus_test_password@localhost:5433/nexus_test?schema=public';

const env = loadEnv({
  NODE_ENV: 'test',
  DATABASE_URL: testDbUrl,
  AUTH_PROVIDER: 'test',
  LLM_PROVIDER: 'mock',
});

const app = createApp(env);
const prisma = getPrismaClient();

async function cleanDatabase(): Promise<void> {
  await prisma.auditLog.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.workspace.deleteMany();
  await prisma.organizationMember.deleteMany();
  await prisma.organization.deleteMany();
  await prisma.userProfile.deleteMany();
}

describe('Clerk Profile Sync & Invitation Email Verification', () => {
  beforeAll(() => {
    process.env.DATABASE_URL = testDbUrl;
  });

  beforeEach(async () => {
    await cleanDatabase();
  });

  afterAll(async () => {
    await cleanDatabase();
    await disconnectPrisma();
  });

  it('syncs verified profile via fetchRemoteProfile once and skips redundant remote lookups', async () => {
    const fetchRemoteProfile = vi.fn(async (clerkUserId: string) => ({
      clerkUserId,
      email: 'synced@acme.com',
      emailVerified: true,
      name: 'Synced User',
    }));

    const mockClerkProvider: AuthProvider = {
      verifyBearerToken: async () => ({ clerkUserId: 'user_clerk_sync_1' }),
      fetchRemoteProfile,
    };

    // First call: not in DB -> fetches from Clerk
    const p1 = await resolveAndSyncUserProfile(
      { clerkUserId: 'user_clerk_sync_1' },
      mockClerkProvider,
    );
    expect(p1.email).toBe('synced@acme.com');
    expect(p1.emailVerified).toBe(true);
    expect(fetchRemoteProfile).toHaveBeenCalledTimes(1);

    // Second call: already verified in DB -> avoids unnecessary Clerk API call
    const p2 = await resolveAndSyncUserProfile(
      { clerkUserId: 'user_clerk_sync_1' },
      mockClerkProvider,
    );
    expect(p2.id).toBe(p1.id);
    expect(fetchRemoteProfile).toHaveBeenCalledTimes(1);
  });

  it('rejects accounts with missing email safely', async () => {
    const res = await request(app)
      .get('/api/v1/me')
      .set('Authorization', 'Bearer test:c_missing:missing:NoEmail');
    expect(res.status).toBe(403);
    expect(res.body.error.code).toBe('FORBIDDEN');
  });

  it('enforces verified primary email, normalized email matching, and valid/invalid invitation acceptance', async () => {
    const ownerToken = 'Bearer test:c_inv_owner:owner@acme.com:Alice Owner';

    const orgRes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', ownerToken)
      .send({ name: 'Invite Corp', slug: 'invite-corp' });
    const orgId = orgRes.body.data.organization.id as string;
    const wsId = orgRes.body.data.defaultWorkspace.id as string;

    // Invite Bob with lowercase email
    const invRes = await request(app)
      .post('/api/v1/invitations')
      .set('Authorization', ownerToken)
      .set('X-Organization-Id', orgId)
      .set('X-Workspace-Id', wsId)
      .send({ email: 'bob.member@acme.com', role: OrgRole.MEMBER });
    expect(invRes.status).toBe(201);
    const inviteToken = invRes.body.data.inviteToken as string;

    // 1. Unverified primary email -> rejected 403
    const unverifiedRes = await request(app)
      .post('/api/v1/invitations/accept')
      .set('Authorization', 'Bearer test:c_bob:bob.member@acme.com:Bob:unverified')
      .send({ token: inviteToken });
    expect(unverifiedRes.status).toBe(403);
    expect(unverifiedRes.body.error.message).toMatch(/verified primary email/i);

    // 2. Wrong email -> rejected 403
    const wrongEmailRes = await request(app)
      .post('/api/v1/invitations/accept')
      .set('Authorization', 'Bearer test:c_eve:eve@acme.com:Eve')
      .send({ token: inviteToken });
    expect(wrongEmailRes.status).toBe(403);

    // 3. Invalid token -> rejected 404
    const invalidTokenRes = await request(app)
      .post('/api/v1/invitations/accept')
      .set('Authorization', 'Bearer test:c_bob:bob.member@acme.com:Bob')
      .send({ token: 'invalid-token-123456' });
    expect(invalidTokenRes.status).toBe(404);

    // 4. Verified email with mixed casing -> normalized match succeeds
    const validRes = await request(app)
      .post('/api/v1/invitations/accept')
      .set('Authorization', 'Bearer test:c_bob:Bob.Member@ACME.com:Bob')
      .send({ token: inviteToken });
    expect(validRes.status).toBe(200);
    expect(validRes.body.data.role).toBe(OrgRole.MEMBER);
  });

  it('creates a new profile for a new Clerk user and returns the same profile on repeat sign-in', async () => {
    const first = await request(app)
      .get('/api/v1/me')
      .set('Authorization', 'Bearer test:c_new_user_1:new.user@acme.com:New User');
    expect(first.status).toBe(200);
    expect(first.body.data.clerkUserId).toBe('c_new_user_1');
    expect(first.body.data.email).toBe('new.user@acme.com');

    const second = await request(app)
      .get('/api/v1/me')
      .set('Authorization', 'Bearer test:c_new_user_1:new.user@acme.com:New User');
    expect(second.status).toBe(200);
    expect(second.body.data.id).toBe(first.body.data.id);
  });

  it('rejects with 409 CONFLICT when email is already associated with a different Clerk profile without overwriting it', async () => {
    const original = await request(app)
      .get('/api/v1/me')
      .set('Authorization', 'Bearer test:c_original_1:shared@acme.com:Original Owner');
    expect(original.status).toBe(200);
    const originalId = original.body.data.id as string;

    // A different Clerk user with the same email (mixed case) tries /api/v1/me, /api/v1/orgs, POST /api/v1/orgs
    const meConflict = await request(app)
      .get('/api/v1/me')
      .set('Authorization', 'Bearer test:c_imposter_2:Shared@ACME.com:Other User');
    expect(meConflict.status).toBe(409);
    expect(meConflict.body.error.code).toBe('CONFLICT');

    const orgsConflict = await request(app)
      .get('/api/v1/orgs')
      .set('Authorization', 'Bearer test:c_imposter_2:shared@acme.com:Other User');
    expect(orgsConflict.status).toBe(409);
    expect(orgsConflict.body.error.code).toBe('CONFLICT');

    const createOrgConflict = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', 'Bearer test:c_imposter_2:shared@acme.com:Other User')
      .send({ name: 'Hijack Org', slug: 'hijack-org' });
    expect(createOrgConflict.status).toBe(409);
    expect(createOrgConflict.body.error.code).toBe('CONFLICT');

    // Original profile must remain untouched
    const persisted = await prisma.userProfile.findUniqueOrThrow({
      where: { id: originalId },
    });
    expect(persisted.clerkUserId).toBe('c_original_1');
    expect(persisted.name).toBe('Original Owner');
  });

  it('allows an existing Clerk user to change their email to an unused email, and rejects colliding email', async () => {
    const aliceInitial = await request(app)
      .get('/api/v1/me')
      .set('Authorization', 'Bearer test:c_alice_email:alice.old@acme.com:Alice');
    expect(aliceInitial.status).toBe(200);
    const aliceId = aliceInitial.body.data.id as string;

    const bobInitial = await request(app)
      .get('/api/v1/me')
      .set('Authorization', 'Bearer test:c_bob_email:bob@acme.com:Bob');
    expect(bobInitial.status).toBe(200);

    // Alice changes to a new unused email -> succeeds, keeps same UserProfile.id
    const aliceUpdated = await request(app)
      .get('/api/v1/me')
      .set('Authorization', 'Bearer test:c_alice_email:alice.new@acme.com:Alice');
    expect(aliceUpdated.status).toBe(200);
    expect(aliceUpdated.body.data.id).toBe(aliceId);
    expect(aliceUpdated.body.data.email).toBe('alice.new@acme.com');

    // Alice tries to change to Bob's email -> 409 CONFLICT, Bob's profile untouched
    const aliceCollision = await request(app)
      .get('/api/v1/me')
      .set('Authorization', 'Bearer test:c_alice_email:bob@acme.com:Alice');
    expect(aliceCollision.status).toBe(409);
    expect(aliceCollision.body.error.code).toBe('CONFLICT');

    const bobPersisted = await prisma.userProfile.findUniqueOrThrow({
      where: { clerkUserId: 'c_bob_email' },
    });
    expect(bobPersisted.email).toBe('bob@acme.com');
  });

  it('handles repeated concurrent requests for a new Clerk user idempotently', async () => {
    const fetchRemoteProfile = vi.fn(async (clerkUserId: string) => {
      await new Promise((resolve) => setTimeout(resolve, 20));
      return {
        clerkUserId,
        email: 'concurrent@acme.com',
        emailVerified: true,
        name: 'Concurrent User',
      };
    });

    const mockProvider: AuthProvider = {
      verifyBearerToken: async () => ({ clerkUserId: 'user_concurrent_1' }),
      fetchRemoteProfile,
    };

    const profiles = await Promise.all(
      Array.from({ length: 6 }, () =>
        resolveAndSyncUserProfile({ clerkUserId: 'user_concurrent_1' }, mockProvider),
      ),
    );

    const uniqueIds = new Set(profiles.map((p) => p.id));
    expect(uniqueIds.size).toBe(1);
    expect(fetchRemoteProfile).toHaveBeenCalledTimes(1);

    // Also verify concurrent HTTP requests (/me and /orgs) for a brand-new user
    const [meRes, orgsRes] = await Promise.all([
      request(app)
        .get('/api/v1/me')
        .set('Authorization', 'Bearer test:c_concurrent_http:http.concurrent@acme.com:Http User'),
      request(app)
        .get('/api/v1/orgs')
        .set('Authorization', 'Bearer test:c_concurrent_http:http.concurrent@acme.com:Http User'),
    ]);

    expect(meRes.status).toBe(200);
    expect(orgsRes.status).toBe(200);
  });

  it('enforces single winner and 409 CONFLICT when two different Clerk IDs concurrently claim the same email on create or update', async () => {
    const inlineProvider: AuthProvider = {
      verifyBearerToken: async () => ({ clerkUserId: 'unused' }),
    };

    type Outcome =
      | { ok: true; clerkUserId: string; id: string }
      | { ok: false; clerkUserId: string; error: unknown };

    const runSync = (
      clerkUserId: string,
      email: string,
      name: string,
    ): Promise<Outcome> =>
      resolveAndSyncUserProfile(
        { clerkUserId, email, emailVerified: true, name },
        inlineProvider,
      ).then(
        (profile) => ({ ok: true as const, clerkUserId, id: profile.id }),
        (error) => ({ ok: false as const, clerkUserId, error }),
      );

    // 1. Concurrent creation by two different Clerk IDs with the exact same normalized email
    const createOutcomes = await Promise.all([
      runSync('user_race_create_a', 'race.create@acme.com', 'Race A'),
      runSync('user_race_create_b', 'race.create@acme.com', 'Race B'),
    ]);

    const createWinners = createOutcomes.filter(
      (o): o is Extract<Outcome, { ok: true }> => o.ok,
    );
    const createLosers = createOutcomes.filter(
      (o): o is Extract<Outcome, { ok: false }> => !o.ok,
    );

    expect(createWinners).toHaveLength(1);
    expect(createLosers).toHaveLength(1);
    expect(createLosers[0]?.error).toBeInstanceOf(AppError);
    expect((createLosers[0]?.error as AppError).statusCode).toBe(409);
    expect((createLosers[0]?.error as AppError).code).toBe(ApiErrorCode.CONFLICT);

    const createPersisted = await prisma.userProfile.findMany({
      where: { email: 'race.create@acme.com' },
    });
    expect(createPersisted).toHaveLength(1);
    expect(createPersisted[0]?.clerkUserId).toBe(createWinners[0]?.clerkUserId);

    // 2. Concurrent email updates by two existing Clerk identities attempting to claim the same email
    await resolveAndSyncUserProfile(
      {
        clerkUserId: 'user_race_upd_a',
        email: 'upd.a@acme.com',
        emailVerified: true,
        name: 'Update A',
      },
      inlineProvider,
    );
    await resolveAndSyncUserProfile(
      {
        clerkUserId: 'user_race_upd_b',
        email: 'upd.b@acme.com',
        emailVerified: true,
        name: 'Update B',
      },
      inlineProvider,
    );

    const updateOutcomes = await Promise.all([
      runSync('user_race_upd_a', 'claimed.target@acme.com', 'Update A'),
      runSync('user_race_upd_b', 'claimed.target@acme.com', 'Update B'),
    ]);

    const updateWinners = updateOutcomes.filter(
      (o): o is Extract<Outcome, { ok: true }> => o.ok,
    );
    const updateLosers = updateOutcomes.filter(
      (o): o is Extract<Outcome, { ok: false }> => !o.ok,
    );

    expect(updateWinners).toHaveLength(1);
    expect(updateLosers).toHaveLength(1);
    expect(updateLosers[0]?.error).toBeInstanceOf(AppError);
    expect((updateLosers[0]?.error as AppError).statusCode).toBe(409);
    expect((updateLosers[0]?.error as AppError).code).toBe(ApiErrorCode.CONFLICT);

    const updatePersisted = await prisma.userProfile.findMany({
      where: { email: 'claimed.target@acme.com' },
    });
    expect(updatePersisted).toHaveLength(1);
    expect(updatePersisted[0]?.clerkUserId).toBe(updateWinners[0]?.clerkUserId);
  });

  it('migrates external Clerk identity safely while preserving UserProfile ID, organizations, and workspaces', async () => {
    const ownerRes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', 'Bearer test:user_old_clerk_1:mig.owner@acme.com:Migration Owner')
      .send({ name: 'Preserved Corp', slug: 'preserved-corp' });
    expect(ownerRes.status).toBe(201);
    const orgId = ownerRes.body.data.organization.id as string;
    const wsId = ownerRes.body.data.defaultWorkspace.id as string;

    const before = await prisma.userProfile.findUniqueOrThrow({
      where: { clerkUserId: 'user_old_clerk_1' },
    });

    // Rejects mismatched email
    await expect(
      migrateProfileClerkIdentity({
        profileId: before.id,
        expectedOldClerkUserId: 'user_old_clerk_1',
        newClerkUserId: 'user_new_clerk_2',
        verifiedEmail: 'wrong@acme.com',
      }),
    ).rejects.toThrowError(/does not match/);

    // Rejects mismatched expectedOldClerkUserId
    await expect(
      migrateProfileClerkIdentity({
        profileId: before.id,
        expectedOldClerkUserId: 'user_wrong_old',
        newClerkUserId: 'user_new_clerk_2',
        verifiedEmail: 'mig.owner@acme.com',
      }),
    ).rejects.toThrowError(/does not match/);

    // Valid migration succeeds, preserves internal UUID, and is idempotent
    const migrated = await migrateProfileClerkIdentity({
      profileId: before.id,
      expectedOldClerkUserId: 'user_old_clerk_1',
      newClerkUserId: 'user_new_clerk_2',
      verifiedEmail: 'Mig.Owner@ACME.com',
    });
    expect(migrated.id).toBe(before.id);
    expect(migrated.clerkUserId).toBe('user_new_clerk_2');

    const idempotent = await migrateProfileClerkIdentity({
      profileId: before.id,
      expectedOldClerkUserId: 'user_old_clerk_1',
      newClerkUserId: 'user_new_clerk_2',
      verifiedEmail: 'mig.owner@acme.com',
    });
    expect(idempotent.id).toBe(before.id);

    // Verify migrated Clerk user can access existing org & workspace
    const orgsRes = await request(app)
      .get('/api/v1/orgs')
      .set('Authorization', 'Bearer test:user_new_clerk_2:mig.owner@acme.com:Migration Owner');
    expect(orgsRes.status).toBe(200);
    expect(orgsRes.body.data).toHaveLength(1);
    expect(orgsRes.body.data[0].id).toBe(orgId);
    expect(orgsRes.body.data[0].workspaces[0].id).toBe(wsId);
  });

  it('serves /bootstrap and /dashboard/summary in a single round-trip with strict tenant scoping', async () => {
    const token = 'Bearer test:c_boot_1:boot@acme.com:Boot Owner';

    const unauthRes = await request(app).get('/api/v1/bootstrap');
    expect(unauthRes.status).toBe(401);

    const orgRes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', token)
      .send({ name: 'Bootstrap Corp', slug: 'bootstrap-corp' });
    expect(orgRes.status).toBe(201);
    const orgId = orgRes.body.data.organization.id as string;
    const wsId = orgRes.body.data.defaultWorkspace.id as string;

    const bootRes = await request(app).get('/api/v1/bootstrap').set('Authorization', token);
    expect(bootRes.status).toBe(200);
    expect(bootRes.body.data.user.email).toBe('boot@acme.com');
    expect(bootRes.body.data.organizations).toHaveLength(1);
    expect(bootRes.body.data.organizations[0].id).toBe(orgId);

    const projRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', token)
      .set('X-Organization-Id', orgId)
      .set('X-Workspace-Id', wsId)
      .send({ name: 'Boot Project' });
    expect(projRes.status).toBe(201);

    const summaryRes = await request(app)
      .get('/api/v1/dashboard/summary')
      .set('Authorization', token)
      .set('X-Organization-Id', orgId)
      .set('X-Workspace-Id', wsId);
    expect(summaryRes.status).toBe(200);
    expect(summaryRes.body.data.projectsTotal).toBe(1);
    expect(summaryRes.body.data.overdueTotal).toBe(0);
    expect(summaryRes.body.data.pendingApprovalsCount).toBe(0);
    expect(summaryRes.body.data.executionsTotal).toBe(0);
  });
});
