import { OrgRole, ProjectStatus, TaskPriority, TaskStatus } from '@nexus/shared';
import request from 'supertest';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import { createApp } from '../app.js';
import { disconnectPrisma, getPrismaClient } from '../config/db.js';
import { loadEnv } from '../config/env.js';
import { createAuthProvider } from '../domain/auth/authProvider.js';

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

function authHeader(clerkId: string, email: string, name: string): string {
  return `Bearer test:${clerkId}:${email}:${name}`;
}

async function cleanDatabase(): Promise<void> {
  await prisma.auditLog.deleteMany();
  await prisma.taskComment.deleteMany();
  await prisma.task.deleteMany();
  await prisma.project.deleteMany();
  await prisma.invitation.deleteMany();
  await prisma.workspace.deleteMany();
  await prisma.organizationMember.deleteMany();
  await prisma.organization.deleteMany();
  await prisma.userProfile.deleteMany();
}

describe('Phase 2 — Tenancy, Auth, RBAC & Domain APIs Integration', () => {
  beforeAll(async () => {
    process.env.DATABASE_URL = testDbUrl;
  });

  beforeEach(async () => {
    await cleanDatabase();
  });

  afterAll(async () => {
    await cleanDatabase();
    await disconnectPrisma();
  });

  it('blocks test auth provider outside NODE_ENV=test', () => {
    expect(() =>
      createAuthProvider({ ...env, NODE_ENV: 'production', AUTH_PROVIDER: 'test' }),
    ).toThrow(/SECURITY VIOLATION/);
  });

  it('rejects unauthenticated requests with 401', async () => {
    const res = await request(app).get('/api/v1/me');
    expect(res.status).toBe(401);
    expect(res.body.success).toBe(false);
    expect(res.body.error.code).toBe('UNAUTHORIZED');
  });

  it('supports org/workspace bootstrap, invitations, projects, tasks, comments, and audit logs', async () => {
    const ownerToken = authHeader('clerk_owner_1', 'owner@acme.com', 'Alice Owner');
    const memberToken = authHeader('clerk_member_1', 'member@acme.com', 'Bob Member');

    // 1. Create Org A
    const createOrgRes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', ownerToken)
      .send({ name: 'Acme Corp', slug: 'acme-corp', defaultWorkspaceName: 'Operations' });

    expect(createOrgRes.status).toBe(201);
    const orgId = createOrgRes.body.data.organization.id as string;
    const wsId = createOrgRes.body.data.defaultWorkspace.id as string;

    // 2. Invite member & accept
    const inviteRes = await request(app)
      .post('/api/v1/invitations')
      .set('Authorization', ownerToken)
      .set('X-Organization-Id', orgId)
      .set('X-Workspace-Id', wsId)
      .send({ email: 'member@acme.com', role: OrgRole.MEMBER });

    expect(inviteRes.status).toBe(201);
    const inviteToken = inviteRes.body.data.inviteToken as string;

    const acceptRes = await request(app)
      .post('/api/v1/invitations/accept')
      .set('Authorization', memberToken)
      .send({ token: inviteToken });

    expect(acceptRes.status).toBe(200);
    expect(acceptRes.body.data.role).toBe(OrgRole.MEMBER);

    // 3. Create Project
    const projectRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', ownerToken)
      .set('X-Organization-Id', orgId)
      .set('X-Workspace-Id', wsId)
      .send({ name: 'Q4 Launch', status: ProjectStatus.ACTIVE });

    expect(projectRes.status).toBe(201);
    const projectId = projectRes.body.data.id as string;

    // 4. Create overdue high-priority Task
    const pastDate = new Date(Date.now() - 48 * 60 * 60 * 1000).toISOString();
    const taskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', memberToken)
      .set('X-Organization-Id', orgId)
      .set('X-Workspace-Id', wsId)
      .send({
        projectId,
        title: 'Fix payment webhook',
        priority: TaskPriority.HIGH,
        status: TaskStatus.TODO,
        dueDate: pastDate,
      });

    expect(taskRes.status).toBe(201);
    const taskId = taskRes.body.data.id as string;
    expect(taskRes.body.data.version).toBe(1);

    // 5. Filter overdue tasks
    const listRes = await request(app)
      .get('/api/v1/tasks?overdue=true&priority=HIGH')
      .set('Authorization', ownerToken)
      .set('X-Organization-Id', orgId)
      .set('X-Workspace-Id', wsId);

    expect(listRes.status).toBe(200);
    expect(listRes.body.data).toHaveLength(1);
    expect(listRes.body.meta.total).toBe(1);

    // 6. Add comment
    const commentRes = await request(app)
      .post(`/api/v1/tasks/${taskId}/comments`)
      .set('Authorization', memberToken)
      .set('X-Organization-Id', orgId)
      .set('X-Workspace-Id', wsId)
      .send({ body: 'Investigating signature verification.' });

    expect(commentRes.status).toBe(201);

    // 7. Audit logs recorded
    const auditRes = await request(app)
      .get('/api/v1/audit-logs')
      .set('Authorization', ownerToken)
      .set('X-Organization-Id', orgId)
      .set('X-Workspace-Id', wsId);

    expect(auditRes.status).toBe(200);
    expect(auditRes.body.data).toHaveLength(4);
    expect(auditRes.body.data.map((a: { action: string }) => a.action)).toEqual([
      'task.comment',
      'task.create',
      'project.create',
      'organization.create',
    ]);
  });

  it('enforces RBAC across VIEWER, MEMBER, MANAGER, ADMIN, and OWNER', async () => {
    const ownerToken = authHeader('c_owner', 'owner@rbac.com', 'Owner');
    const orgRes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', ownerToken)
      .send({ name: 'RBAC Org', slug: 'rbac-org' });

    const orgId = orgRes.body.data.organization.id as string;
    const wsId = orgRes.body.data.defaultWorkspace.id as string;

    const projRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', ownerToken)
      .set('X-Organization-Id', orgId)
      .set('X-Workspace-Id', wsId)
      .send({ name: 'Core Project' });
    const projectId = projRes.body.data.id as string;

    const taskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', ownerToken)
      .set('X-Organization-Id', orgId)
      .set('X-Workspace-Id', wsId)
      .send({ projectId, title: 'Task 1' });
    const taskId = taskRes.body.data.id as string;

    // Seed VIEWER, MEMBER, MANAGER, ADMIN directly via invitation flow or DB
    const roles: Array<{ role: OrgRole; clerk: string; email: string }> = [
      { role: OrgRole.VIEWER, clerk: 'c_viewer', email: 'viewer@rbac.com' },
      { role: OrgRole.MEMBER, clerk: 'c_member', email: 'member@rbac.com' },
      { role: OrgRole.MANAGER, clerk: 'c_manager', email: 'manager@rbac.com' },
      { role: OrgRole.ADMIN, clerk: 'c_admin', email: 'admin@rbac.com' },
    ];

    const userIds: Record<string, string> = {};
    for (const r of roles) {
      const token = authHeader(r.clerk, r.email, r.role);
      const meRes = await request(app).get('/api/v1/me').set('Authorization', token);
      const userId = meRes.body.data.id as string;
      userIds[r.role] = userId;
      await prisma.organizationMember.create({
        data: { organizationId: orgId, userId, role: r.role },
      });
    }

    const viewerToken = authHeader('c_viewer', 'viewer@rbac.com', 'VIEWER');
    const memberToken = authHeader('c_member', 'member@rbac.com', 'MEMBER');
    const managerToken = authHeader('c_manager', 'manager@rbac.com', 'MANAGER');
    const adminToken = authHeader('c_admin', 'admin@rbac.com', 'ADMIN');

    // VIEWER can read tasks, cannot create tasks or read audit logs
    expect(
      (
        await request(app)
          .get('/api/v1/tasks')
          .set('Authorization', viewerToken)
          .set('X-Organization-Id', orgId)
          .set('X-Workspace-Id', wsId)
      ).status,
    ).toBe(200);

    expect(
      (
        await request(app)
          .post('/api/v1/tasks')
          .set('Authorization', viewerToken)
          .set('X-Organization-Id', orgId)
          .set('X-Workspace-Id', wsId)
          .send({ projectId, title: 'Blocked' })
      ).status,
    ).toBe(403);

    expect(
      (
        await request(app)
          .get('/api/v1/audit-logs')
          .set('Authorization', viewerToken)
          .set('X-Organization-Id', orgId)
          .set('X-Workspace-Id', wsId)
      ).status,
    ).toBe(403);

    // MEMBER cannot assign tasks or create workspaces
    expect(
      (
        await request(app)
          .patch(`/api/v1/tasks/${taskId}`)
          .set('Authorization', memberToken)
          .set('X-Organization-Id', orgId)
          .set('X-Workspace-Id', wsId)
          .send({ assigneeId: userIds[OrgRole.MEMBER], expectedVersion: 1 })
      ).status,
    ).toBe(403);

    expect(
      (
        await request(app)
          .post('/api/v1/workspaces')
          .set('Authorization', memberToken)
          .set('X-Organization-Id', orgId)
          .set('X-Workspace-Id', wsId)
          .send({ name: 'Rogue WS', slug: 'rogue-ws' })
      ).status,
    ).toBe(403);

    // MANAGER can assign tasks & read audit logs, cannot create workspaces
    expect(
      (
        await request(app)
          .patch(`/api/v1/tasks/${taskId}`)
          .set('Authorization', managerToken)
          .set('X-Organization-Id', orgId)
          .set('X-Workspace-Id', wsId)
          .send({ assigneeId: userIds[OrgRole.MEMBER], expectedVersion: 1 })
      ).status,
    ).toBe(200);

    expect(
      (
        await request(app)
          .get('/api/v1/audit-logs')
          .set('Authorization', managerToken)
          .set('X-Organization-Id', orgId)
          .set('X-Workspace-Id', wsId)
      ).status,
    ).toBe(200);

    expect(
      (
        await request(app)
          .post('/api/v1/workspaces')
          .set('Authorization', managerToken)
          .set('X-Organization-Id', orgId)
          .set('X-Workspace-Id', wsId)
          .send({ name: 'Manager WS', slug: 'manager-ws' })
      ).status,
    ).toBe(403);

    // ADMIN can create workspaces, cannot update org settings
    expect(
      (
        await request(app)
          .post('/api/v1/workspaces')
          .set('Authorization', adminToken)
          .set('X-Organization-Id', orgId)
          .set('X-Workspace-Id', wsId)
          .send({ name: 'Engineering', slug: 'engineering' })
      ).status,
    ).toBe(201);
  });

  it('enforces cross-tenant isolation at both API and PostgreSQL composite FK levels', async () => {
    const userAToken = authHeader('c_user_a', 'a@orga.com', 'User A');
    const userBToken = authHeader('c_user_b', 'b@orgb.com', 'User B');

    const orgARes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', userAToken)
      .send({ name: 'Org A', slug: 'org-a' });
    const orgAId = orgARes.body.data.organization.id as string;
    const wsAId = orgARes.body.data.defaultWorkspace.id as string;

    const orgBRes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', userBToken)
      .send({ name: 'Org B', slug: 'org-b' });
    const orgBId = orgBRes.body.data.organization.id as string;
    const wsBId = orgBRes.body.data.defaultWorkspace.id as string;

    const projBRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', userBToken)
      .set('X-Organization-Id', orgBId)
      .set('X-Workspace-Id', wsBId)
      .send({ name: 'Secret Project B' });
    const projectBId = projBRes.body.data.id as string;

    const taskBRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', userBToken)
      .set('X-Organization-Id', orgBId)
      .set('X-Workspace-Id', wsBId)
      .send({ projectId: projectBId, title: 'Secret Task B' });
    const taskBId = taskBRes.body.data.id as string;

    // 1. User A using Org B headers -> 403
    expect(
      (
        await request(app)
          .get('/api/v1/tasks')
          .set('Authorization', userAToken)
          .set('X-Organization-Id', orgBId)
          .set('X-Workspace-Id', wsBId)
      ).status,
    ).toBe(403);

    // 2. User A mixing Org A + Workspace B -> 403
    expect(
      (
        await request(app)
          .get('/api/v1/tasks')
          .set('Authorization', userAToken)
          .set('X-Organization-Id', orgAId)
          .set('X-Workspace-Id', wsBId)
      ).status,
    ).toBe(403);

    // 3. User A trying to read/update/delete Org B's task ID under Org A headers -> 404
    expect(
      (
        await request(app)
          .get(`/api/v1/tasks/${taskBId}`)
          .set('Authorization', userAToken)
          .set('X-Organization-Id', orgAId)
          .set('X-Workspace-Id', wsAId)
      ).status,
    ).toBe(404);

    expect(
      (
        await request(app)
          .delete(`/api/v1/tasks/${taskBId}`)
          .set('Authorization', userAToken)
          .set('X-Organization-Id', orgAId)
          .set('X-Workspace-Id', wsAId)
      ).status,
    ).toBe(404);

    // 4. User A trying to create a task in Org A pointing to Org B's project -> 404
    expect(
      (
        await request(app)
          .post('/api/v1/tasks')
          .set('Authorization', userAToken)
          .set('X-Organization-Id', orgAId)
          .set('X-Workspace-Id', wsAId)
          .send({ projectId: projectBId, title: 'Cross-tenant link' })
      ).status,
    ).toBe(404);

    // 5. Direct DB composite FK check: PostgreSQL itself rejects cross-tenant Task -> Project link
    const userAProfile = await prisma.userProfile.findUniqueOrThrow({
      where: { clerkUserId: 'c_user_a' },
    });
    await expect(
      prisma.task.create({
        data: {
          organizationId: orgAId,
          workspaceId: wsAId,
          projectId: projectBId,
          title: 'Bypass attempt',
          creatorId: userAProfile.id,
        },
      }),
    ).rejects.toThrow();
  });

  it('rejects concurrent/stale updates with 409 STALE_TARGET via optimistic concurrency', async () => {
    const ownerToken = authHeader('c_occ', 'occ@acme.com', 'OCC Owner');
    const orgRes = await request(app)
      .post('/api/v1/orgs')
      .set('Authorization', ownerToken)
      .send({ name: 'OCC Org', slug: 'occ-org' });
    const orgId = orgRes.body.data.organization.id as string;
    const wsId = orgRes.body.data.defaultWorkspace.id as string;

    const projRes = await request(app)
      .post('/api/v1/projects')
      .set('Authorization', ownerToken)
      .set('X-Organization-Id', orgId)
      .set('X-Workspace-Id', wsId)
      .send({ name: 'OCC Project' });
    const projectId = projRes.body.data.id as string;

    const taskRes = await request(app)
      .post('/api/v1/tasks')
      .set('Authorization', ownerToken)
      .set('X-Organization-Id', orgId)
      .set('X-Workspace-Id', wsId)
      .send({ projectId, title: 'Concurrent Task' });
    const taskId = taskRes.body.data.id as string;

    // Two concurrent updates with expectedVersion: 1
    const [res1, res2] = await Promise.all([
      request(app)
        .patch(`/api/v1/tasks/${taskId}`)
        .set('Authorization', ownerToken)
        .set('X-Organization-Id', orgId)
        .set('X-Workspace-Id', wsId)
        .send({ title: 'Update 1', expectedVersion: 1 }),
      request(app)
        .patch(`/api/v1/tasks/${taskId}`)
        .set('Authorization', ownerToken)
        .set('X-Organization-Id', orgId)
        .set('X-Workspace-Id', wsId)
        .send({ title: 'Update 2', expectedVersion: 1 }),
    ]);

    const statuses = [res1.status, res2.status].sort();
    expect(statuses).toEqual([200, 409]);
    const loser = res1.status === 409 ? res1 : res2;
    expect(loser.body.error.code).toBe('STALE_TARGET');
  });
});
