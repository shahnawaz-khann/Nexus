import crypto from 'node:crypto';
import { ActionName, ActionStatus, ApiErrorCode, ExecutionStatus, TaskStatus } from '@nexus/shared';
import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../config/db.js';
import type { TenantContext } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';

export interface FailureClassification {
  code: string;
  message: string;
  isRetryable: boolean;
}

export function classifyFailure(err: unknown): FailureClassification {
  if (err instanceof AppError) {
    const nonRetryableCodes = new Set<string>([
      ApiErrorCode.FORBIDDEN,
      ApiErrorCode.NOT_FOUND,
      ApiErrorCode.VALIDATION_ERROR,
      ApiErrorCode.STALE_TARGET,
      ApiErrorCode.PLAN_TAMPERED,
      ApiErrorCode.CONFLICT,
    ]);
    return {
      code: err.code,
      message: err.message,
      isRetryable: !nonRetryableCodes.has(err.code),
    };
  }

  if (err instanceof Prisma.PrismaClientKnownRequestError) {
    // P2034 = transaction conflict / deadlock -> retryable
    if (err.code === 'P2034') {
      return {
        code: 'DB_SERIALIZATION_CONFLICT',
        message: 'Transient database transaction conflict',
        isRetryable: true,
      };
    }
    return {
      code: `PRISMA_${err.code}`,
      message: err.message,
      isRetryable: false,
    };
  }

  return {
    code: ApiErrorCode.INTERNAL_ERROR,
    message: err instanceof Error ? err.message : 'Unexpected execution failure',
    isRetryable: true,
  };
}

/**
 * Reclaims stale QUEUED/RUNNING executions using a conditional status-and-heartbeat update
 * and rotates the leaseToken (fencing token) so any paused old runner is fenced out.
 */
export async function reclaimStaleExecutions(staleThresholdMs = 120_000): Promise<number> {
  const prisma = getPrismaClient();
  const cutoff = new Date(Date.now() - staleThresholdMs);

  const result = await prisma.workflowExecution.updateMany({
    where: {
      status: { in: [ExecutionStatus.QUEUED, ExecutionStatus.RUNNING] },
      heartbeatAt: { lt: cutoff },
    },
    data: {
      status: ExecutionStatus.FAILED,
      isRetryable: true,
      leaseToken: `RECLAIMED_${crypto.randomUUID()}`,
      errorSummary: 'Reclaimed stale execution after heartbeat timeout',
      completedAt: new Date(),
    },
  });

  return result.count;
}

/**
 * Inspects persisted ExecutionAction and actual target DB state before retrying
 * a FAILED action (in case a connection drop occurred during commit).
 */
export async function inspectActionBeforeRetry(
  tenant: TenantContext,
  action: {
    id: string;
    actionName: string;
    status: string;
    isRetryable: boolean;
    workflowStep: {
      targetIdsJson: unknown;
      targetVersionJson: unknown;
    };
  },
): Promise<'SKIP_ALREADY_COMMITTED' | 'SAFE_TO_RETRY'> {
  if (action.status === ActionStatus.SUCCEEDED) {
    return 'SKIP_ALREADY_COMMITTED';
  }

  const prisma = getPrismaClient();
  const targetIds = action.workflowStep.targetIdsJson as Record<string, string>;
  const targetVersions = action.workflowStep.targetVersionJson as Record<string, number>;

  // Check if a mutating action with uncertain commit outcome actually committed
  if (action.actionName === ActionName.TASK_ASSIGN && targetIds.taskId && targetVersions.task) {
    const task = await prisma.task.findFirst({
      where: {
        id: targetIds.taskId,
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
      },
      select: { assigneeId: true, version: true },
    });
    if (
      task &&
      task.version === targetVersions.task + 1 &&
      task.assigneeId === targetIds.assigneeId
    ) {
      await prisma.executionAction.update({
        where: { id: action.id },
        data: {
          status: ActionStatus.SUCCEEDED,
          completedAt: new Date(),
          outputJson: { taskId: targetIds.taskId, assigneeId: task.assigneeId, recovered: true },
        },
      });
      return 'SKIP_ALREADY_COMMITTED';
    }
  }

  if (action.actionName === ActionName.TASK_COMPLETE && targetIds.taskId && targetVersions.task) {
    const task = await prisma.task.findFirst({
      where: {
        id: targetIds.taskId,
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
      },
      select: { status: true, version: true },
    });
    if (task && task.version === targetVersions.task + 1 && task.status === TaskStatus.DONE) {
      await prisma.executionAction.update({
        where: { id: action.id },
        data: {
          status: ActionStatus.SUCCEEDED,
          completedAt: new Date(),
          outputJson: { taskId: targetIds.taskId, status: task.status, recovered: true },
        },
      });
      return 'SKIP_ALREADY_COMMITTED';
    }
  }

  if (!action.isRetryable) {
    throw new AppError(
      409,
      ApiErrorCode.CONFLICT,
      `Action ${action.actionName} failed with a non-retryable error; please re-plan`,
    );
  }

  return 'SAFE_TO_RETRY';
}
