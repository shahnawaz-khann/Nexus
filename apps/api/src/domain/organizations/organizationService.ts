import { ApiErrorCode, AuditStatus, OrgRole } from '@nexus/shared';
import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../config/db.js';
import { recordAuditEvent } from '../../core/audit/auditService.js';
import { AppError } from '../../middleware/errorHandler.js';

export async function listUserOrganizations(userId: string) {
  const prisma = getPrismaClient();
  const memberships = await prisma.organizationMember.findMany({
    where: {
      userId,
      organization: { archivedAt: null },
    },
    include: {
      organization: {
        include: {
          workspaces: {
            where: { archivedAt: null },
            orderBy: { createdAt: 'asc' },
          },
        },
      },
    },
    orderBy: { createdAt: 'asc' },
  });

  return memberships.map((m) => ({
    ...m.organization,
    role: m.role,
  }));
}

export async function createOrganization(
  userId: string,
  input: { name: string; slug: string; defaultWorkspaceName: string },
  correlationId: string,
) {
  const prisma = getPrismaClient();
  try {
    return await prisma.$transaction(async (tx) => {
      const org = await tx.organization.create({
        data: {
          name: input.name,
          slug: input.slug,
          ownerId: userId,
        },
      });

      await tx.organizationMember.create({
        data: {
          organizationId: org.id,
          userId,
          role: OrgRole.OWNER,
        },
      });

      const workspace = await tx.workspace.create({
        data: {
          organizationId: org.id,
          name: input.defaultWorkspaceName,
          slug: 'general',
        },
      });

      await recordAuditEvent(
        {
          organizationId: org.id,
          workspaceId: workspace.id,
          actorId: userId,
          action: 'organization.create',
          resourceType: 'Organization',
          resourceId: org.id,
          status: AuditStatus.SUCCEEDED,
          summary: `Created organization "${org.name}" with workspace "${workspace.name}"`,
          correlationId,
        },
        tx,
      );

      return { organization: org, defaultWorkspace: workspace, role: OrgRole.OWNER };
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError(409, ApiErrorCode.CONFLICT, 'Organization slug is already in use');
    }
    throw err;
  }
}

export async function getOrganizationById(organizationId: string) {
  const prisma = getPrismaClient();
  const org = await prisma.organization.findFirst({
    where: { id: organizationId, archivedAt: null },
    include: {
      workspaces: {
        where: { archivedAt: null },
        orderBy: { createdAt: 'asc' },
      },
    },
  });
  if (!org) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Organization not found');
  }
  return org;
}

export async function updateOrganization(
  organizationId: string,
  actorId: string,
  input: { name?: string },
  correlationId: string,
) {
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const existing = await tx.organization.findFirst({
      where: { id: organizationId, archivedAt: null },
    });
    if (!existing) {
      throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Organization not found');
    }

    const updated = await tx.organization.update({
      where: { id: organizationId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
      },
    });

    await recordAuditEvent(
      {
        organizationId,
        actorId,
        action: 'organization.update',
        resourceType: 'Organization',
        resourceId: organizationId,
        status: AuditStatus.SUCCEEDED,
        summary: `Updated organization "${updated.name}"`,
        correlationId,
      },
      tx,
    );

    return updated;
  });
}
