import { ActionName, AuditStatus, TaskStatus, VerificationStatus } from '@nexus/shared';
import { getPrismaClient } from '../../config/db.js';
import { recordAuditEvent } from '../../core/audit/auditService.js';
import type { TenantContext } from '../../middleware/auth.js';

export interface VerificationResult {
  status: VerificationStatus;
  detail: string;
}

/**
 * Read-only post-commit verifier.
 * Database is the source of truth; verification failure never triggers mutation retries.
 */
export async function verifyActionOutcome(
  tenant: TenantContext,
  actionId: string,
  actionName: ActionName,
  targetIds: Record<string, string>,
  output: Record<string, unknown>,
  correlationId: string,
): Promise<VerificationResult> {
  const prisma = getPrismaClient();
  let result: VerificationResult = {
    status: VerificationStatus.VERIFIED,
    detail: 'Verified read-only outcome',
  };

  try {
    switch (actionName) {
      case ActionName.TASK_ASSIGN: {
        const task = await prisma.task.findFirst({
          where: {
            id: targetIds.taskId,
            organizationId: tenant.organizationId,
            workspaceId: tenant.workspaceId,
          },
          select: { assigneeId: true },
        });
        if (!task || task.assigneeId !== targetIds.assigneeId) {
          result = {
            status: VerificationStatus.VERIFICATION_FAILED,
            detail: `Expected assigneeId=${targetIds.assigneeId}, got ${task?.assigneeId ?? 'null'}`,
          };
        } else {
          result = {
            status: VerificationStatus.VERIFIED,
            detail: `Confirmed task ${targetIds.taskId} assigned to ${targetIds.assigneeId}`,
          };
        }
        break;
      }

      case ActionName.TASK_COMPLETE: {
        const task = await prisma.task.findFirst({
          where: {
            id: targetIds.taskId,
            organizationId: tenant.organizationId,
            workspaceId: tenant.workspaceId,
          },
          select: { status: true, completedAt: true },
        });
        if (!task || task.status !== TaskStatus.DONE || !task.completedAt) {
          result = {
            status: VerificationStatus.VERIFICATION_FAILED,
            detail: `Expected task status DONE, got ${task?.status ?? 'missing'}`,
          };
        } else {
          result = {
            status: VerificationStatus.VERIFIED,
            detail: `Confirmed task ${targetIds.taskId} marked DONE`,
          };
        }
        break;
      }

      case ActionName.TASK_CREATE:
      case ActionName.TASK_UPDATE: {
        const taskId = (output.taskId as string | undefined) ?? targetIds.taskId;
        const task = await prisma.task.findFirst({
          where: {
            id: taskId,
            organizationId: tenant.organizationId,
            workspaceId: tenant.workspaceId,
            archivedAt: null,
          },
          select: { id: true },
        });
        if (!task) {
          result = {
            status: VerificationStatus.VERIFICATION_FAILED,
            detail: `Task ${taskId ?? 'unknown'} not found in DB after commit`,
          };
        } else {
          result = {
            status: VerificationStatus.VERIFIED,
            detail: `Confirmed task ${task.id} persisted in DB`,
          };
        }
        break;
      }

      case ActionName.PROJECT_UPDATE: {
        const project = await prisma.project.findFirst({
          where: {
            id: targetIds.projectId,
            organizationId: tenant.organizationId,
            workspaceId: tenant.workspaceId,
          },
          select: { id: true },
        });
        if (!project) {
          result = {
            status: VerificationStatus.VERIFICATION_FAILED,
            detail: `Project ${targetIds.projectId} missing after commit`,
          };
        } else {
          result = {
            status: VerificationStatus.VERIFIED,
            detail: `Confirmed project ${project.id} updated in DB`,
          };
        }
        break;
      }

      case ActionName.REPORT_GENERATE: {
        const reportId = output.reportId as string | undefined;
        const report = reportId
          ? await prisma.report.findFirst({
              where: {
                id: reportId,
                organizationId: tenant.organizationId,
                workspaceId: tenant.workspaceId,
              },
              select: { id: true },
            })
          : null;
        if (!report) {
          result = {
            status: VerificationStatus.VERIFICATION_FAILED,
            detail: `Report ${reportId ?? 'unknown'} not found in DB`,
          };
        } else {
          result = {
            status: VerificationStatus.VERIFIED,
            detail: `Confirmed report ${report.id} persisted in DB`,
          };
        }
        break;
      }

      default:
        result = {
          status: VerificationStatus.VERIFIED,
          detail: `Verified read-only action ${actionName}`,
        };
    }
  } catch (err) {
    result = {
      status: VerificationStatus.VERIFICATION_FAILED,
      detail: err instanceof Error ? err.message : 'Verification query failed',
    };
  }

  await prisma.executionAction.update({
    where: { id: actionId },
    data: {
      verificationStatus: result.status,
      verificationDetail: result.detail,
    },
  });

  if (result.status === VerificationStatus.VERIFICATION_FAILED) {
    await recordAuditEvent({
      organizationId: tenant.organizationId,
      workspaceId: tenant.workspaceId,
      actorId: tenant.userId,
      action: `${actionName}.verify`,
      resourceType: 'ExecutionAction',
      resourceId: actionId,
      status: AuditStatus.VERIFICATION_FAILED,
      summary: `Post-commit verification failed: ${result.detail}`,
      correlationId,
    });
  }

  return result;
}
