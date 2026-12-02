import { ApiErrorCode, AuditStatus } from '@nexus/shared';
import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../config/db.js';
import { recordAuditEvent } from '../../core/audit/auditService.js';
import { AppError } from '../../middleware/errorHandler.js';

export async function listWorkspaces(organizationId: string) {
  const prisma = getPrismaClient();
  return prisma.workspace.findMany({
    where: { organizationId, archivedAt: null },
    orderBy: { createdAt: 'asc' },
  });
}

export async function createWorkspace(
  organizationId: string,
  actorId: string,
  input: { name: string; slug: string },
  correlationId: string,
) {
  const prisma = getPrismaClient();
  try {
    return await prisma.$transaction(async (tx) => {
      const workspace = await tx.workspace.create({
        data: {
          organizationId,
          name: input.name,
          slug: input.slug,
        },
      });

      await recordAuditEvent(
        {
          organizationId,
          workspaceId: workspace.id,
          actorId,
          action: 'workspace.create',
          resourceType: 'Workspace',
          resourceId: workspace.id,
          status: AuditStatus.SUCCEEDED,
          summary: `Created workspace "${workspace.name}"`,
          correlationId,
        },
        tx,
      );

      return workspace;
    });
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError(409, ApiErrorCode.CONFLICT, 'Workspace slug already exists in this organization');
    }
    throw err;
  }
}

export async function updateWorkspace(
  organizationId: string,
  workspaceId: string,
  actorId: string,
  input: { name?: string },
  correlationId: string,
) {
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const existing = await tx.workspace.findFirst({
      where: { id: workspaceId, organizationId, archivedAt: null },
    });
    if (!existing) {
      throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Workspace not found');
    }

    const updated = await tx.workspace.update({
      where: { id: workspaceId },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
      },
    });

    await recordAuditEvent(
      {
        organizationId,
        workspaceId,
        actorId,
        action: 'workspace.update',
        resourceType: 'Workspace',
        resourceId: workspaceId,
        status: AuditStatus.SUCCEEDED,
        summary: `Updated workspace "${updated.name}"`,
        correlationId,
      },
      tx,
    );

    return updated;
  });
}
