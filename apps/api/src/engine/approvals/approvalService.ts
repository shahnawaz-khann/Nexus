import {
  ApiErrorCode,
  ApprovalStatus,
  AuditStatus,
  OrgRole,
  RiskLevel,
  WorkflowStatus,
} from '@nexus/shared';
import { getPrismaClient } from '../../config/db.js';
import { recordAuditEvent } from '../../core/audit/auditService.js';
import { createNotification } from '../../core/notifications/notificationService.js';
import type { TenantContext } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';

export async function listApprovals(tenant: TenantContext, status?: ApprovalStatus) {
  const prisma = getPrismaClient();
  return prisma.approval.findMany({
    where: {
      organizationId: tenant.organizationId,
      workspaceId: tenant.workspaceId,
      ...(status ? { status } : {}),
    },
    orderBy: { createdAt: 'desc' },
    include: {
      workflow: {
        select: { id: true, intentSummary: true, rawCommand: true, status: true, planHash: true },
      },
      requestedBy: { select: { id: true, name: true, email: true } },
      decidedBy: { select: { id: true, name: true, email: true } },
    },
  });
}

export async function decideApproval(
  tenant: TenantContext,
  approvalId: string,
  decision: 'APPROVED' | 'REJECTED',
  reason: string | undefined,
  correlationId: string,
) {
  const prisma = getPrismaClient();

  return prisma.$transaction(async (tx) => {
    const approval = await tx.approval.findFirst({
      where: {
        id: approvalId,
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
      },
      include: {
        workflow: {
          include: { steps: true },
        },
      },
    });

    if (!approval) {
      throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Approval request not found');
    }

    if (approval.status !== ApprovalStatus.PENDING) {
      throw new AppError(409, ApiErrorCode.CONFLICT, 'Approval has already been decided');
    }

    // Separation of duties: prevent self-approval on HIGH/CRITICAL workflows
    // whenever another ADMIN or OWNER exists in the organization.
    const hasHighRisk = approval.workflow.steps.some(
      (s) => s.riskLevel === RiskLevel.HIGH || s.riskLevel === RiskLevel.CRITICAL,
    );
    if (decision === 'APPROVED' && hasHighRisk && approval.requestedById === tenant.userId) {
      const otherApprovers = await tx.organizationMember.count({
        where: {
          organizationId: tenant.organizationId,
          role: { in: [OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MANAGER] },
          userId: { not: tenant.userId },
        },
      });
      if (otherApprovers > 0) {
        throw new AppError(
          403,
          ApiErrorCode.FORBIDDEN,
          'Separation of duties: cannot self-approve HIGH/CRITICAL workflow when another approver exists',
        );
      }
    }

    // Atomic conditional update ensures mutual exclusion against concurrent decisions
    const updated = await tx.approval.updateMany({
      where: {
        id: approval.id,
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        status: ApprovalStatus.PENDING,
      },
      data: {
        status: decision,
        decidedById: tenant.userId,
        reason: reason ?? null,
        decidedAt: new Date(),
      },
    });

    if (updated.count === 0) {
      throw new AppError(409, ApiErrorCode.CONFLICT, 'Approval was decided concurrently');
    }

    const nextWorkflowStatus =
      decision === ApprovalStatus.APPROVED ? WorkflowStatus.READY : WorkflowStatus.CANCELLED;

    await tx.workflow.update({
      where: { id: approval.workflowId },
      data: { status: nextWorkflowStatus },
    });

    await recordAuditEvent(
      {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        actorId: tenant.userId,
        action: decision === ApprovalStatus.APPROVED ? 'approval.approve' : 'approval.reject',
        resourceType: 'Approval',
        resourceId: approval.id,
        status: AuditStatus.SUCCEEDED,
        summary: `${decision} workflow "${approval.workflow.intentSummary}"`,
        correlationId,
      },
      tx,
    );

    await createNotification(
      {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        userId: approval.requestedById,
        type: `APPROVAL_${decision}`,
        title: `Workflow ${decision.toLowerCase()}`,
        message: `Your workflow "${approval.workflow.intentSummary}" was ${decision.toLowerCase()}.`,
        resourceType: 'Workflow',
        resourceId: approval.workflowId,
      },
      tx,
    );

    return tx.approval.findUniqueOrThrow({ where: { id: approval.id } });
  });
}
