import {
  ACTION_CATALOGUE_METADATA,
  ApiErrorCode,
  type IntentStep,
  TaskStatus,
} from '@nexus/shared';
import type { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../config/db.js';
import type { TenantContext } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';

export interface ClarificationCandidate {
  id: string;
  label: string;
  subtitle?: string;
}

export interface ClarificationQuestion {
  key: string;
  entityType: 'Task' | 'User' | 'Project';
  prompt: string;
  candidates: ClarificationCandidate[];
}

export interface ResolvedStepSpec {
  stepOrder: number;
  actionName: IntentStep['actionName'];
  rationale: string;
  inputParams: Record<string, unknown>;
  targetIds: Record<string, string>;
  targetVersions: Record<string, number>;
  requiredPermission: string;
  riskLevel: 'LOW' | 'MEDIUM' | 'HIGH' | 'CRITICAL';
  requiresApproval: boolean;
}

export type EntityResolutionOutcome =
  | {
      status: 'CLARIFICATION_REQUIRED';
      prompt: string;
      questions: ClarificationQuestion[];
    }
  | {
      status: 'RESOLVED';
      steps: ResolvedStepSpec[];
    };

export async function resolveWorkflowEntities(
  tenant: TenantContext,
  steps: IntentStep[],
  selections: Record<string, string> = {},
): Promise<EntityResolutionOutcome> {
  const prisma = getPrismaClient();
  const questions: ClarificationQuestion[] = [];
  const resolvedSteps: ResolvedStepSpec[] = [];

  for (let i = 0; i < steps.length; i++) {
    const step = steps[i]!;
    const meta = ACTION_CATALOGUE_METADATA[step.actionName];
    const targetIds: Record<string, string> = {};
    const targetVersions: Record<string, number> = {};
    const inputParams: Record<string, unknown> = { ...step.params };

    // 1. Resolve Task
    if (step.taskSelector) {
      const selKey = `step_${i}_task`;
      const selectedTaskId = selections[selKey] ?? step.taskSelector.taskId;

      if (selectedTaskId) {
        const task = await prisma.task.findFirst({
          where: {
            id: selectedTaskId,
            organizationId: tenant.organizationId,
            workspaceId: tenant.workspaceId,
            archivedAt: null,
          },
          select: { id: true, title: true, version: true },
        });
        if (!task) {
          throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Selected task not found in workspace');
        }
        targetIds.taskId = task.id;
        targetVersions.task = task.version;
      } else {
        const where: Prisma.TaskWhereInput = {
          organizationId: tenant.organizationId,
          workspaceId: tenant.workspaceId,
          archivedAt: null,
          ...(step.taskSelector.titleQuery
            ? { title: { contains: step.taskSelector.titleQuery, mode: 'insensitive' } }
            : {}),
          ...(step.taskSelector.priority ? { priority: step.taskSelector.priority } : {}),
          ...(step.taskSelector.status ? { status: step.taskSelector.status } : {}),
          ...(step.taskSelector.overdue
            ? {
                dueDate: { lt: new Date() },
                status: { notIn: [TaskStatus.DONE, TaskStatus.CANCELLED] },
              }
            : {}),
        };

        const orderBy: Prisma.TaskOrderByWithRelationInput[] =
          step.taskSelector.selectMode === 'NEWEST'
            ? [{ createdAt: 'desc' }]
            : step.taskSelector.selectMode === 'HIGHEST_PRIORITY'
              ? [{ priority: 'desc' }, { createdAt: 'asc' }]
              : [{ createdAt: 'asc' }];

        const matches = await prisma.task.findMany({
          where,
          orderBy,
          take: 10,
          select: { id: true, title: true, status: true, priority: true, version: true },
        });

        if (matches.length === 0) {
          throw new AppError(
            404,
            ApiErrorCode.NOT_FOUND,
            'No matching task found in this workspace',
          );
        }

        if (step.taskSelector.selectMode === 'EXACT' && matches.length > 1) {
          questions.push({
            key: selKey,
            entityType: 'Task',
            prompt: 'Multiple matching tasks found. Which task did you mean?',
            candidates: matches.map((m) => ({
              id: m.id,
              label: m.title,
              subtitle: `${m.priority} • ${m.status}`,
            })),
          });
        } else {
          const picked = matches[0]!;
          targetIds.taskId = picked.id;
          targetVersions.task = picked.version;
        }
      }
    }

    // 2. Resolve User (assignee)
    if (step.userSelector) {
      const selKey = `step_${i}_user`;
      const selectedUserId = selections[selKey] ?? step.userSelector.userId;

      if (step.userSelector.isCurrentUser) {
        targetIds.assigneeId = tenant.userId;
      } else if (selectedUserId) {
        const member = await prisma.organizationMember.findUnique({
          where: {
            organizationId_userId: {
              organizationId: tenant.organizationId,
              userId: selectedUserId,
            },
          },
          select: { userId: true },
        });
        if (!member) {
          throw new AppError(
            404,
            ApiErrorCode.NOT_FOUND,
            'Selected user is not a member of this organization',
          );
        }
        targetIds.assigneeId = member.userId;
      } else if (step.userSelector.nameOrEmailQuery) {
        const q = step.userSelector.nameOrEmailQuery;
        const members = await prisma.organizationMember.findMany({
          where: {
            organizationId: tenant.organizationId,
            user: {
              OR: [
                { name: { contains: q, mode: 'insensitive' } },
                { email: { contains: q, mode: 'insensitive' } },
              ],
            },
          },
          include: {
            user: { select: { id: true, name: true, email: true } },
          },
          take: 10,
        });

        if (members.length === 0) {
          throw new AppError(
            404,
            ApiErrorCode.NOT_FOUND,
            `No organization member found matching "${q}"`,
          );
        }

        if (members.length > 1) {
          questions.push({
            key: selKey,
            entityType: 'User',
            prompt: `Multiple members match "${q}". Please select one:`,
            candidates: members.map((m) => ({
              id: m.user.id,
              label: m.user.name,
              subtitle: m.user.email,
            })),
          });
        } else {
          targetIds.assigneeId = members[0]!.user.id;
        }
      }
    }

    // 3. Resolve Project
    if (step.projectSelector) {
      const selKey = `step_${i}_project`;
      const selectedProjectId = selections[selKey] ?? step.projectSelector.projectId;

      if (selectedProjectId) {
        const project = await prisma.project.findFirst({
          where: {
            id: selectedProjectId,
            organizationId: tenant.organizationId,
            workspaceId: tenant.workspaceId,
            archivedAt: null,
          },
          select: { id: true, version: true },
        });
        if (!project) {
          throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Selected project not found in workspace');
        }
        targetIds.projectId = project.id;
        targetVersions.project = project.version;
      } else {
        const projects = await prisma.project.findMany({
          where: {
            organizationId: tenant.organizationId,
            workspaceId: tenant.workspaceId,
            archivedAt: null,
            ...(step.projectSelector.nameQuery
              ? { name: { contains: step.projectSelector.nameQuery, mode: 'insensitive' } }
              : {}),
            ...(step.projectSelector.status ? { status: step.projectSelector.status } : {}),
          },
          orderBy: { createdAt: 'asc' },
          take: 10,
          select: { id: true, name: true, status: true, version: true },
        });

        if (projects.length === 0) {
          throw new AppError(404, ApiErrorCode.NOT_FOUND, 'No matching project found in workspace');
        }

        if (projects.length > 1) {
          questions.push({
            key: selKey,
            entityType: 'Project',
            prompt: 'Multiple matching projects found. Which project did you mean?',
            candidates: projects.map((p) => ({
              id: p.id,
              label: p.name,
              subtitle: p.status,
            })),
          });
        } else {
          targetIds.projectId = projects[0]!.id;
          targetVersions.project = projects[0]!.version;
        }
      }
    }

    resolvedSteps.push({
      stepOrder: i + 1,
      actionName: step.actionName,
      rationale: step.rationale,
      inputParams,
      targetIds,
      targetVersions,
      requiredPermission: meta.requiredPermission,
      riskLevel: meta.riskLevel,
      requiresApproval: meta.requiresApproval,
    });
  }

  if (questions.length > 0) {
    return {
      status: 'CLARIFICATION_REQUIRED',
      prompt: questions.map((q) => q.prompt).join(' '),
      questions,
    };
  }

  return {
    status: 'RESOLVED',
    steps: resolvedSteps,
  };
}
