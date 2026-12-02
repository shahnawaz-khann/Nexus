import {
  ActionName,
  ApiErrorCode,
  ProjectStatus,
  ReportType,
  TaskPriority,
  TaskStatus,
} from '@nexus/shared';
import type { Prisma } from '@prisma/client';
import { createAndPersistReport } from '../../domain/reports/reportService.js';
import type { TenantContext } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';

export interface ActionExecutionContext {
  tenant: TenantContext;
  tx: Prisma.TransactionClient;
  inputParams: Record<string, unknown>;
  targetIds: Record<string, string>;
  targetVersions: Record<string, number>;
  correlationId: string;
}

export interface ActionExecutionResult {
  resourceType: string;
  resourceId: string | null;
  summary: string;
  output: Record<string, unknown>;
}

/**
 * Executes a single allowlisted action inside an already-open Prisma transaction.
 * Enforces tenant scoping and optimistic concurrency version checks.
 */
export async function executeAllowlistedAction(
  actionName: ActionName,
  ctx: ActionExecutionContext,
): Promise<ActionExecutionResult> {
  const { tenant, tx, inputParams, targetIds, targetVersions, correlationId } = ctx;

  switch (actionName) {
    case ActionName.TASK_LIST: {
      const tasks = await tx.task.findMany({
        where: {
          organizationId: tenant.organizationId,
          workspaceId: tenant.workspaceId,
          archivedAt: null,
        },
        take: 25,
        orderBy: { createdAt: 'desc' },
        select: { id: true, title: true, status: true, priority: true, dueDate: true },
      });
      return {
        resourceType: 'Task',
        resourceId: null,
        summary: `Listed ${tasks.length} tasks`,
        output: { count: tasks.length, tasks },
      };
    }

    case ActionName.TASK_GET: {
      const taskId = targetIds.taskId;
      if (!taskId) throw new AppError(400, ApiErrorCode.VALIDATION_ERROR, 'Missing target taskId');
      const task = await tx.task.findFirst({
        where: {
          id: taskId,
          organizationId: tenant.organizationId,
          workspaceId: tenant.workspaceId,
          archivedAt: null,
        },
      });
      if (!task) throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Target task not found');
      return {
        resourceType: 'Task',
        resourceId: task.id,
        summary: `Retrieved task "${task.title}"`,
        output: { taskId: task.id, title: task.title, status: task.status, version: task.version },
      };
    }

    case ActionName.TASK_CREATE: {
      const projectId = targetIds.projectId;
      const title = typeof inputParams.title === 'string' ? inputParams.title : 'Untitled Task';
      if (!projectId) {
        throw new AppError(400, ApiErrorCode.VALIDATION_ERROR, 'Missing target projectId');
      }
      const task = await tx.task.create({
        data: {
          organizationId: tenant.organizationId,
          workspaceId: tenant.workspaceId,
          projectId,
          title,
          description:
            typeof inputParams.description === 'string' ? inputParams.description : null,
          priority: (inputParams.priority as TaskPriority) ?? TaskPriority.MEDIUM,
          status: TaskStatus.TODO,
          creatorId: tenant.userId,
          assigneeId: targetIds.assigneeId ?? null,
        },
      });
      return {
        resourceType: 'Task',
        resourceId: task.id,
        summary: `Created task "${task.title}"`,
        output: { taskId: task.id, title: task.title, version: task.version },
      };
    }

    case ActionName.TASK_ASSIGN: {
      const taskId = targetIds.taskId;
      const assigneeId = targetIds.assigneeId;
      const expectedVersion = targetVersions.task;
      if (!taskId || !assigneeId || expectedVersion === undefined) {
        throw new AppError(
          400,
          ApiErrorCode.VALIDATION_ERROR,
          'Missing taskId, assigneeId, or expectedVersion for task.assign',
        );
      }

      // Re-verify assignee belongs to organization
      const member = await tx.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId: tenant.organizationId,
            userId: assigneeId,
          },
        },
      });
      if (!member) {
        throw new AppError(400, ApiErrorCode.VALIDATION_ERROR, 'Assignee is not an org member');
      }

      const res = await tx.task.updateMany({
        where: {
          id: taskId,
          organizationId: tenant.organizationId,
          workspaceId: tenant.workspaceId,
          archivedAt: null,
          version: expectedVersion,
        },
        data: {
          assigneeId,
          version: { increment: 1 },
        },
      });
      if (res.count === 0) {
        throw new AppError(
          409,
          ApiErrorCode.STALE_TARGET,
          'Target task was modified or deleted after planning; please re-plan',
        );
      }

      const updated = await tx.task.findUniqueOrThrow({ where: { id: taskId } });
      return {
        resourceType: 'Task',
        resourceId: updated.id,
        summary: `Assigned task "${updated.title}" to ${assigneeId}`,
        output: {
          taskId: updated.id,
          assigneeId: updated.assigneeId,
          newVersion: updated.version,
        },
      };
    }

    case ActionName.TASK_COMPLETE: {
      const taskId = targetIds.taskId;
      const expectedVersion = targetVersions.task;
      if (!taskId || expectedVersion === undefined) {
        throw new AppError(400, ApiErrorCode.VALIDATION_ERROR, 'Missing taskId or version');
      }

      const res = await tx.task.updateMany({
        where: {
          id: taskId,
          organizationId: tenant.organizationId,
          workspaceId: tenant.workspaceId,
          archivedAt: null,
          version: expectedVersion,
        },
        data: {
          status: TaskStatus.DONE,
          completedAt: new Date(),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) {
        throw new AppError(
          409,
          ApiErrorCode.STALE_TARGET,
          'Target task changed since planning; please re-plan',
        );
      }

      const updated = await tx.task.findUniqueOrThrow({ where: { id: taskId } });
      return {
        resourceType: 'Task',
        resourceId: updated.id,
        summary: `Completed task "${updated.title}"`,
        output: { taskId: updated.id, status: updated.status, newVersion: updated.version },
      };
    }

    case ActionName.TASK_UPDATE: {
      const taskId = targetIds.taskId;
      const expectedVersion = targetVersions.task;
      if (!taskId || expectedVersion === undefined) {
        throw new AppError(400, ApiErrorCode.VALIDATION_ERROR, 'Missing taskId or version');
      }

      const res = await tx.task.updateMany({
        where: {
          id: taskId,
          organizationId: tenant.organizationId,
          workspaceId: tenant.workspaceId,
          archivedAt: null,
          version: expectedVersion,
        },
        data: {
          ...(typeof inputParams.title === 'string' ? { title: inputParams.title } : {}),
          ...(typeof inputParams.status === 'string'
            ? { status: inputParams.status as TaskStatus }
            : {}),
          ...(typeof inputParams.priority === 'string'
            ? { priority: inputParams.priority as TaskPriority }
            : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) {
        throw new AppError(409, ApiErrorCode.STALE_TARGET, 'Target task changed since planning');
      }

      const updated = await tx.task.findUniqueOrThrow({ where: { id: taskId } });
      return {
        resourceType: 'Task',
        resourceId: updated.id,
        summary: `Updated task "${updated.title}"`,
        output: { taskId: updated.id, status: updated.status, newVersion: updated.version },
      };
    }

    case ActionName.PROJECT_LIST: {
      const projects = await tx.project.findMany({
        where: {
          organizationId: tenant.organizationId,
          workspaceId: tenant.workspaceId,
          archivedAt: null,
        },
        take: 25,
        select: { id: true, name: true, status: true, dueDate: true },
      });
      return {
        resourceType: 'Project',
        resourceId: null,
        summary: `Listed ${projects.length} projects`,
        output: { count: projects.length, projects },
      };
    }

    case ActionName.PROJECT_GET: {
      const projectId = targetIds.projectId;
      if (!projectId) {
        throw new AppError(400, ApiErrorCode.VALIDATION_ERROR, 'Missing target projectId');
      }
      const project = await tx.project.findFirst({
        where: {
          id: projectId,
          organizationId: tenant.organizationId,
          workspaceId: tenant.workspaceId,
          archivedAt: null,
        },
      });
      if (!project) throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Project not found');
      return {
        resourceType: 'Project',
        resourceId: project.id,
        summary: `Retrieved project "${project.name}"`,
        output: { projectId: project.id, name: project.name, status: project.status },
      };
    }

    case ActionName.PROJECT_UPDATE: {
      const projectId = targetIds.projectId;
      const expectedVersion = targetVersions.project;
      if (!projectId || expectedVersion === undefined) {
        throw new AppError(400, ApiErrorCode.VALIDATION_ERROR, 'Missing projectId or version');
      }
      const res = await tx.project.updateMany({
        where: {
          id: projectId,
          organizationId: tenant.organizationId,
          workspaceId: tenant.workspaceId,
          archivedAt: null,
          version: expectedVersion,
        },
        data: {
          ...(typeof inputParams.status === 'string'
            ? { status: inputParams.status as ProjectStatus }
            : {}),
          ...(typeof inputParams.title === 'string' ? { name: inputParams.title } : {}),
          version: { increment: 1 },
        },
      });
      if (res.count === 0) {
        throw new AppError(409, ApiErrorCode.STALE_TARGET, 'Target project changed since planning');
      }
      const updated = await tx.project.findUniqueOrThrow({ where: { id: projectId } });
      return {
        resourceType: 'Project',
        resourceId: updated.id,
        summary: `Updated project "${updated.name}"`,
        output: { projectId: updated.id, status: updated.status, newVersion: updated.version },
      };
    }

    case ActionName.REPORT_GENERATE: {
      const reportType = (inputParams.reportType as ReportType) ?? ReportType.TASK_SUMMARY;
      const reportTitle =
        typeof inputParams.reportTitle === 'string' ? inputParams.reportTitle : undefined;
      const report = await createAndPersistReport(
        tenant,
        {
          type: reportType,
          title: reportTitle,
          projectId: targetIds.projectId,
        },
        correlationId,
        tx,
      );
      return {
        resourceType: 'Report',
        resourceId: report.id,
        summary: `Generated report "${report.title}"`,
        output: { reportId: report.id, type: report.type, title: report.title },
      };
    }
  }
}
