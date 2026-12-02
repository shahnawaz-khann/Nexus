import { OrgRole } from '@nexus/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { createApp } from '../app.js';
import { disconnectPrisma, getPrismaClient } from '../config/db.js';
import { loadEnv } from '../config/env.js';
import type { AuthProvider } from '../domain/auth/authProvider.js';
import { resolveAndSyncUserProfile } from '../domain/auth/userProfileService.js';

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
});
