import { ApiErrorCode, AuditStatus, TaskPriority, TaskStatus } from '@nexus/shared';
import type { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../config/db.js';
import { recordAuditEvent } from '../../core/audit/auditService.js';
import { AppError } from '../../middleware/errorHandler.js';
import type { TenantContext } from '../../middleware/auth.js';

export async function listTasks(
  tenant: TenantContext,
  query: {
    page: number;
    pageSize: number;
    projectId?: string;
    status?: TaskStatus;
    priority?: TaskPriority;
    assigneeId?: string;
    overdue?: boolean;
    search?: string;
  },
) {
  const prisma = getPrismaClient();
  const where: Prisma.TaskWhereInput = {
    organizationId: tenant.organizationId,
    workspaceId: tenant.workspaceId,
    archivedAt: null,
    ...(query.projectId ? { projectId: query.projectId } : {}),
    ...(query.status ? { status: query.status } : {}),
    ...(query.priority ? { priority: query.priority } : {}),
    ...(query.assigneeId ? { assigneeId: query.assigneeId } : {}),
    ...(query.overdue
      ? {
          dueDate: { lt: new Date() },
          status: { notIn: [TaskStatus.DONE, TaskStatus.CANCELLED] },
        }
      : {}),
    ...(query.search
      ? { title: { contains: query.search, mode: 'insensitive' } }
      : {}),
  };

  const [items, total] = await Promise.all([
    prisma.task.findMany({
      where,
      orderBy: [{ dueDate: 'asc' }, { createdAt: 'desc' }],
      skip: (query.page - 1) * query.pageSize,
      take: query.pageSize,
      include: {
        project: { select: { id: true, name: true } },
        assignee: { select: { id: true, name: true, email: true } },
        creator: { select: { id: true, name: true, email: true } },
      },
    }),
    prisma.task.count({ where }),
  ]);

  return { items, total };
}

export async function getTaskById(tenant: TenantContext, taskId: string) {
  const prisma = getPrismaClient();
  const task = await prisma.task.findFirst({
    where: {
      id: taskId,
      organizationId: tenant.organizationId,
      workspaceId: tenant.workspaceId,
      archivedAt: null,
    },
    include: {
      project: { select: { id: true, name: true } },
      assignee: { select: { id: true, name: true, email: true } },
      creator: { select: { id: true, name: true, email: true } },
      comments: {
        orderBy: { createdAt: 'asc' },
        include: { author: { select: { id: true, name: true, email: true } } },
      },
    },
  });

  if (!task) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Task not found');
  }
  return task;
}

export async function createTask(
  tenant: TenantContext,
  input: {
    projectId: string;
    title: string;
    description?: string;
    status: TaskStatus;
    priority: TaskPriority;
    dueDate?: string;
    assigneeId?: string;
  },
  correlationId: string,
) {
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const project = await tx.project.findFirst({
      where: {
        id: input.projectId,
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        archivedAt: null,
      },
      select: { id: true },
    });
    if (!project) {
      throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Project not found in this workspace');
    }

    if (input.assigneeId) {
      const assigneeMember = await tx.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId: tenant.organizationId,
            userId: input.assigneeId,
          },
        },
      });
      if (!assigneeMember) {
        throw new AppError(
          400,
          ApiErrorCode.VALIDATION_ERROR,
          'Assignee must be a member of this organization',
        );
      }
    }

    const task = await tx.task.create({
      data: {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        projectId: input.projectId,
        title: input.title,
        description: input.description ?? null,
        status: input.status,
        priority: input.priority,
        dueDate: input.dueDate ? new Date(input.dueDate) : null,
        assigneeId: input.assigneeId ?? null,
        creatorId: tenant.userId,
        completedAt: input.status === TaskStatus.DONE ? new Date() : null,
      },
    });

    await recordAuditEvent(
      {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        actorId: tenant.userId,
        action: 'task.create',
        resourceType: 'Task',
        resourceId: task.id,
        status: AuditStatus.SUCCEEDED,
        summary: `Created task "${task.title}"`,
        correlationId,
      },
      tx,
    );

    return task;
  });
}

export async function updateTask(
  tenant: TenantContext,
  taskId: string,
  input: {
    title?: string;
    description?: string | null;
    status?: TaskStatus;
    priority?: TaskPriority;
    dueDate?: string | null;
    assigneeId?: string | null;
    expectedVersion: number;
  },
  correlationId: string,
) {
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const existing = await tx.task.findFirst({
      where: {
        id: taskId,
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        archivedAt: null,
      },
    });
    if (!existing) {
      throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Task not found');
    }

    if (input.assigneeId) {
      const assigneeMember = await tx.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId: tenant.organizationId,
            userId: input.assigneeId,
          },
        },
      });
      if (!assigneeMember) {
        throw new AppError(
          400,
          ApiErrorCode.VALIDATION_ERROR,
          'Assignee must be a member of this organization',
        );
      }
    }

    const completedAt =
      input.status === undefined
        ? undefined
        : input.status === TaskStatus.DONE
          ? new Date()
          : null;

    const updatedCount = await tx.task.updateMany({
      where: {
        id: taskId,
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        archivedAt: null,
        version: input.expectedVersion,
      },
      data: {
        ...(input.title !== undefined ? { title: input.title } : {}),
        ...(input.description !== undefined ? { description: input.description } : {}),
        ...(input.status !== undefined ? { status: input.status } : {}),
        ...(input.priority !== undefined ? { priority: input.priority } : {}),
        ...(input.dueDate !== undefined
          ? { dueDate: input.dueDate ? new Date(input.dueDate) : null }
          : {}),
        ...(input.assigneeId !== undefined ? { assigneeId: input.assigneeId } : {}),
        ...(completedAt !== undefined ? { completedAt } : {}),
        version: { increment: 1 },
      },
    });

    if (updatedCount.count === 0) {
      throw new AppError(
        409,
        ApiErrorCode.STALE_TARGET,
        'Task was modified concurrently; refresh and retry',
      );
    }

    const updated = await tx.task.findUniqueOrThrow({ where: { id: taskId } });

    await recordAuditEvent(
      {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        actorId: tenant.userId,
        action: 'task.update',
        resourceType: 'Task',
        resourceId: taskId,
        status: AuditStatus.SUCCEEDED,
        summary: `Updated task "${updated.title}" (v${updated.version})`,
        correlationId,
      },
      tx,
    );

    return updated;
  });
}

export async function archiveTask(
  tenant: TenantContext,
  taskId: string,
  correlationId: string,
) {
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const result = await tx.task.updateMany({
      where: {
        id: taskId,
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        archivedAt: null,
      },
      data: {
        archivedAt: new Date(),
        version: { increment: 1 },
      },
    });

    if (result.count === 0) {
      throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Task not found');
    }

    await recordAuditEvent(
      {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        actorId: tenant.userId,
        action: 'task.archive',
        resourceType: 'Task',
        resourceId: taskId,
        status: AuditStatus.SUCCEEDED,
        summary: `Archived task ${taskId}`,
        correlationId,
      },
      tx,
    );
  });
}

export async function addTaskComment(
  tenant: TenantContext,
  taskId: string,
  body: string,
  correlationId: string,
) {
  const prisma = getPrismaClient();
  return prisma.$transaction(async (tx) => {
    const task = await tx.task.findFirst({
      where: {
        id: taskId,
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        archivedAt: null,
      },
      select: { id: true, title: true },
    });
    if (!task) {
      throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Task not found');
    }

    const comment = await tx.taskComment.create({
      data: {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        taskId: task.id,
        authorId: tenant.userId,
        body,
      },
      include: {
        author: { select: { id: true, name: true, email: true } },
      },
    });

    await recordAuditEvent(
      {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        actorId: tenant.userId,
        action: 'task.comment',
        resourceType: 'TaskComment',
        resourceId: comment.id,
        status: AuditStatus.SUCCEEDED,
        summary: `Added comment on task "${task.title}"`,
        correlationId,
      },
      tx,
    );

    return comment;
  });
}
