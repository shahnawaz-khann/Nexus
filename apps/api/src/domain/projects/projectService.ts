import { ApiErrorCode, AuditStatus, ProjectStatus } from '@nexus/shared';
import type { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../config/db.js';
import { recordAuditEvent } from '../../core/audit/auditService.js';
import { AppError } from '../../middleware/errorHandler.js';
import type { TenantContext } from '../../middleware/auth.js';

export async function listProjects(
  tenant: TenantContext,
  query: { page: number; pageSize: number; status?: ProjectStatus; search?: string },
) {
  const prisma = getPrismaClient();
  const where: Prisma.ProjectWhereInput = {
    organizationId: tenant.organizationId,
    workspaceId: tenant.workspaceId,
    archivedAt: null,
    ...(query.status ? { status: query.status } : {}),
    ...(query.search
      ? { name: { contains: query.search, mode: 'insensitive' } }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.project.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      include: {
        owner: { select: { id: true, name: true, email: true } },
        _count: { select: { tasks: true } },
      },
    }),
    prisma.project.count({ where }),
  ]);

  return { items, total };
}

export async function getProjectById(tenant: TenantContext, projectId: string) {
  const prisma = getPrismaClient();
  const project = await prisma.project.findFirst({
    where: {
      id: projectId,
      organizationId: tenant.organizationId,
      workspaceId: tenant.workspaceId,
      archivedAt: null,
    },
    include: {
      owner: { select: { id: true, name: true, email: true } },
      _count: { select: { tasks: true } },
    },
  });

  if (!project) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Project not found');
  }
  return project;
}

export async function createProject(
  tenant: TenantContext,
  input: { name: string; description?: string; status: ProjectStatus; dueDate?: string },
  correlationId: string,
) {
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const project = await tx.project.create({
      data: {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        name: input.name,
        description: input.description ?? null,
        status: input.status,
        dueDate: input.dueDate ? new Date(input.dueDate) : null,
        ownerId: tenant.userId,
      },
    });

    await recordAuditEvent(
      {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        actorId: tenant.userId,
        action: 'project.create',
        resourceType: 'Project',
        resourceId: project.id,
        status: AuditStatus.SUCCEEDED,
        summary: `Created project "${project.name}"`,
        correlationId,
      },
      tx,
    );

    return project;
  });
}

export async function updateProject(
  tenant: TenantContext,
  projectId: string,
  input: {
    name?: string;
    description?: string | null;
    status?: ProjectStatus;
    dueDate?: string | null;
    expectedVersion: number;
  },
  correlationId: string,
) {
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const existing = await tx.project.findFirst({
      where: {
        id: projectId,
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        archivedAt: null,
      },
    });
    if (!existing) {
      throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Project not found');
    }

    const updatedCount = await tx.project.updateMany({
      where: {
        id: projectId,
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        archivedAt: null,
        version: input.expectedVersion,
      },
      data: {
        ...(input.name !== undefined ? { name: input.name } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.dueDate !== undefined
          ? { dueDate: input.dueDate ? new Date(input.dueDate) : null }
          : {}),
        version: { increment: 1 },
      },
    });

    if (updatedCount.count === 0) {
      throw new AppError(
        409,
        ApiErrorCode.STALE_TARGET,
        'Project was modified concurrently; refresh and retry',
      );
    }

    const updated = await tx.project.findUniqueOrThrow({ where: { id: projectId } });

    await recordAuditEvent(
      {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        actorId: tenant.userId,
        action: 'project.update',
        resourceType: 'Project',
        resourceId: projectId,
        status: AuditStatus.SUCCEEDED,
        summary: `Updated project "${updated.name}" (v${updated.version})`,
        correlationId,
      },
      tx,
    );

    return updated;
  });
}

export async function archiveProject(
  tenant: TenantContext,
  projectId: string,
  correlationId: string,
) {
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const result = await tx.project.updateMany({
      where: {
        id: projectId,
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        archivedAt: null,
      },
      data: {
        archivedAt: new Date(),
        status: ProjectStatus.ARCHIVED,
        version: { increment: 1 },
      },
    });

    if (result.count === 0) {
      throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Project not found');
    }

    await recordAuditEvent(
      {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        actorId: tenant.userId,
        action: 'project.archive',
        resourceType: 'Project',
        resourceId: projectId,
        status: AuditStatus.SUCCEEDED,
        summary: `Archived project ${projectId}`,
        correlationId,
      },
      tx,
    );
  });
}
