import crypto from 'node:crypto';
import {
  ActionName,
  ActionStatus,
  ApiErrorCode,
  ApprovalStatus,
  AuditStatus,
  ExecutionStatus,
  OrgRole,
  Permission,
  WorkflowStatus,
} from '@nexus/shared';
import { Prisma } from '@prisma/client';
import { getPrismaClient } from '../../config/db.js';
import { recordAuditEvent } from '../../core/audit/auditService.js';
import { createNotification } from '../../core/notifications/notificationService.js';
import { assertPermission } from '../../core/permissions/permissionService.js';
import type { TenantContext } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import { executeAllowlistedAction } from '../action-catalogue/actionCatalogue.js';
import { classifyFailure, inspectActionBeforeRetry } from '../recovery/recoveryService.js';
import { verifyActionOutcome } from '../verification/verificationService.js';
import { computePlanHash } from '../workflows/workflowPlanner.js';

export async function executeWorkflow(
  tenant: TenantContext,
  workflowId: string,
  idempotencyKey: string,
  correlationId: string,
) {
  const prisma = getPrismaClient();

  // 1. Idempotency check
  const existingByKey = await prisma.workflowExecution.findUnique({
    where: { idempotencyKey },
    include: { actions: { orderBy: { stepOrder: 'asc' } } },
  });
  if (existingByKey) {
    if (
      existingByKey.organizationId !== tenant.organizationId ||
      existingByKey.workspaceId !== tenant.workspaceId
    ) {
      throw new AppError(403, ApiErrorCode.FORBIDDEN, 'Idempotency key belongs to another tenant');
    }
    return existingByKey;
  }

  // 2. Load workflow, steps, and latest approval
  const workflow = await prisma.workflow.findFirst({
    where: {
      id: workflowId,
      organizationId: tenant.organizationId,
      workspaceId: tenant.workspaceId,
    },
    include: {
      steps: { orderBy: { stepOrder: 'asc' } },
      approvals: { orderBy: { createdAt: 'desc' }, take: 1 },
    },
  });

  if (!workflow) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Workflow not found');
  }

  if (workflow.status === WorkflowStatus.AWAITING_APPROVAL) {
    throw new AppError(409, ApiErrorCode.CONFLICT, 'Workflow is awaiting approval');
  }
  if (workflow.status !== WorkflowStatus.READY) {
    throw new AppError(
      409,
      ApiErrorCode.CONFLICT,
      `Workflow cannot be executed in status ${workflow.status}`,
    );
  }

  // 3. Pre-flight RBAC check for the triggering user & planHash integrity check
  for (const step of workflow.steps) {
    assertPermission(tenant.role, step.requiredPermission as Permission);
  }

  const recomputedHash = computePlanHash(
    workflow.steps.map((s) => ({
      stepOrder: s.stepOrder,
      actionName: s.actionName as ActionName,
      rationale: s.rationale,
      inputParams: s.inputParamsJson as Record<string, unknown>,
      targetIds: s.targetIdsJson as Record<string, string>,
      targetVersions: s.targetVersionJson as Record<string, number>,
      requiredPermission: s.requiredPermission,
      riskLevel: s.riskLevel,
      requiresApproval: s.requiresApproval,
    })),
  );

  if (recomputedHash !== workflow.planHash) {
    throw new AppError(409, ApiErrorCode.PLAN_TAMPERED, 'Workflow planHash integrity check failed');
  }

  const needsApproval = workflow.steps.some((s) => s.requiresApproval);
  if (needsApproval) {
    const latestApproval = workflow.approvals[0];
    if (!latestApproval || latestApproval.status !== ApprovalStatus.APPROVED) {
      throw new AppError(409, ApiErrorCode.CONFLICT, 'Approved approval record is required');
    }
    if (latestApproval.planHash !== workflow.planHash) {
      throw new AppError(
        409,
        ApiErrorCode.PLAN_TAMPERED,
        'Approval planHash does not match current workflow plan',
      );
    }
  }

  // 4. Create WorkflowExecution + ExecutionActions (enforcing partial unique active lock)
  const leaseToken = crypto.randomUUID();
  let executionId: string;
  try {
    const created = await prisma.$transaction(async (tx) => {
      const exec = await tx.workflowExecution.create({
        data: {
          workflowId: workflow.id,
          organizationId: tenant.organizationId,
          workspaceId: tenant.workspaceId,
          triggeredById: tenant.userId,
          idempotencyKey,
          status: ExecutionStatus.RUNNING,
          leaseToken,
          heartbeatAt: new Date(),
          actions: {
            create: workflow.steps.map((s) => ({
              workflowStepId: s.id,
              stepOrder: s.stepOrder,
              actionName: s.actionName,
              status: ActionStatus.PENDING,
              inputJson: {
                params: s.inputParamsJson,
                targetIds: s.targetIdsJson,
                targetVersions: s.targetVersionJson,
              } as Prisma.InputJsonValue,
            })),
          },
        },
      });

      await tx.workflow.update({
        where: { id: workflow.id },
        data: { status: WorkflowStatus.RUNNING },
      });

      return exec;
    });
    executionId = created.id;
  } catch (err) {
    if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
      throw new AppError(
        409,
        ApiErrorCode.CONFLICT,
        'An active execution is already running for this workflow',
      );
    }
    throw err;
  }

  return runExecutionLoop(tenant, executionId, leaseToken, correlationId);
}

export async function retryExecution(
  tenant: TenantContext,
  executionId: string,
  correlationId: string,
) {
  const prisma = getPrismaClient();
  const execution = await prisma.workflowExecution.findFirst({
    where: {
      id: executionId,
      organizationId: tenant.organizationId,
      workspaceId: tenant.workspaceId,
    },
    include: {
      actions: {
        orderBy: { stepOrder: 'asc' },
        include: { workflowStep: true },
      },
    },
  });

  if (!execution) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Workflow execution not found');
  }

  if (
    execution.status !== ExecutionStatus.FAILED &&
    execution.status !== ExecutionStatus.PARTIALLY_COMPLETED
  ) {
    throw new AppError(
      409,
      ApiErrorCode.CONFLICT,
      `Execution in status ${execution.status} cannot be retried`,
    );
  }

  // Inspect actions before claiming retry lock
  for (const action of execution.actions) {
    if (action.status === ActionStatus.FAILED) {
      await inspectActionBeforeRetry(tenant, action);
    }
  }

  const newLeaseToken = crypto.randomUUID();
  const claimed = await prisma.workflowExecution.updateMany({
    where: {
      id: execution.id,
      status: { in: [ExecutionStatus.FAILED, ExecutionStatus.PARTIALLY_COMPLETED] },
    },
    data: {
      status: ExecutionStatus.RUNNING,
      leaseToken: newLeaseToken,
      heartbeatAt: new Date(),
      errorSummary: null,
      completedAt: null,
    },
  });

  if (claimed.count === 0) {
    throw new AppError(409, ApiErrorCode.CONFLICT, 'Execution was already claimed for retry');
  }

  return runExecutionLoop(tenant, execution.id, newLeaseToken, correlationId);
}

export async function cancelExecution(
  tenant: TenantContext,
  executionId: string,
  correlationId: string,
) {
  const prisma = getPrismaClient();
  const res = await prisma.workflowExecution.updateMany({
    where: {
      id: executionId,
      organizationId: tenant.organizationId,
      workspaceId: tenant.workspaceId,
      status: { in: [ExecutionStatus.QUEUED, ExecutionStatus.RUNNING] },
    },
    data: {
      status: ExecutionStatus.CANCELLED,
      completedAt: new Date(),
    },
  });

  if (res.count === 0) {
    throw new AppError(409, ApiErrorCode.CONFLICT, 'Execution is not active or not found');
  }

  const exec = await prisma.workflowExecution.findUniqueOrThrow({ where: { id: executionId } });
  await prisma.workflow.update({
    where: { id: exec.workflowId },
    data: { status: WorkflowStatus.CANCELLED },
  });

  await recordAuditEvent({
    organizationId: tenant.organizationId,
    workspaceId: tenant.workspaceId,
    actorId: tenant.userId,
    action: 'execution.cancel',
    resourceType: 'WorkflowExecution',
    resourceId: executionId,
    status: AuditStatus.SUCCEEDED,
    summary: `Cancelled execution ${executionId}`,
    correlationId,
  });

  return exec;
}

async function runExecutionLoop(
  tenant: TenantContext,
  executionId: string,
  leaseToken: string,
  correlationId: string,
) {
  const prisma = getPrismaClient();
  const execution = await prisma.workflowExecution.findUniqueOrThrow({
    where: { id: executionId },
    include: {
      actions: {
        orderBy: { stepOrder: 'asc' },
        include: { workflowStep: true },
      },
    },
  });

  let anySucceeded = execution.actions.some((a) => a.status === ActionStatus.SUCCEEDED);

  for (const action of execution.actions) {
    // 1. Fencing & Cancellation Check before every step
    const currentExec = await prisma.workflowExecution.findUnique({
      where: { id: executionId },
      select: { status: true, leaseToken: true },
    });

    if (!currentExec || currentExec.leaseToken !== leaseToken) {
      throw new AppError(
        409,
        ApiErrorCode.CONFLICT,
        'Execution lease was reclaimed by recovery; runner fenced out',
      );
    }

    if (currentExec.status === ExecutionStatus.CANCELLED) {
      await prisma.executionAction.updateMany({
        where: { executionId, status: ActionStatus.PENDING },
        data: { status: ActionStatus.SKIPPED },
      });
      return getExecutionById(tenant, executionId);
    }

    // Update heartbeat
    await prisma.workflowExecution.update({
      where: { id: executionId },
      data: { heartbeatAt: new Date() },
    });

    const step = action.workflowStep;
    const targetIds = step.targetIdsJson as Record<string, string>;
    const targetVersions = step.targetVersionJson as Record<string, number>;
    const inputParams = step.inputParamsJson as Record<string, unknown>;

    // 2. Skip already-committed mutations (idempotent retry safety)
    if (action.status === ActionStatus.SUCCEEDED) {
      if (action.verificationStatus !== 'VERIFIED') {
        await verifyActionOutcome(
          tenant,
          action.id,
          action.actionName as ActionName,
          targetIds,
          (action.outputJson as Record<string, unknown>) ?? {},
          correlationId,
        );
      }
      continue;
    }

    // 3. Atomic Step Transaction: Re-verify RBAC + Mutation + ExecutionAction + AuditLog
    try {
      const result = await prisma.$transaction(
        async (tx) => {
          const member = await tx.organizationMember.findUnique({
            where: {
              organizationId_userId: {
                organizationId: tenant.organizationId,
                userId: tenant.userId,
              },
            },
          });
          if (!member) {
            throw new AppError(403, ApiErrorCode.FORBIDDEN, 'Organization membership revoked');
          }
          assertPermission(member.role as OrgRole, step.requiredPermission as Permission);

          const actionResult = await executeAllowlistedAction(action.actionName as ActionName, {
            tenant: { ...tenant, role: member.role as OrgRole },
            tx,
            inputParams,
            targetIds,
            targetVersions,
            correlationId,
          });

          await tx.executionAction.update({
            where: { id: action.id },
            data: {
              status: ActionStatus.SUCCEEDED,
              outputJson: actionResult.output as Prisma.InputJsonValue,
              attemptCount: { increment: 1 },
              startedAt: action.startedAt ?? new Date(),
              completedAt: new Date(),
              errorCode: null,
              errorMessage: null,
              isRetryable: false,
            },
          });

          await recordAuditEvent(
            {
              organizationId: tenant.organizationId,
              workspaceId: tenant.workspaceId,
              actorId: tenant.userId,
              action: action.actionName,
              resourceType: actionResult.resourceType,
              resourceId: actionResult.resourceId,
              status: AuditStatus.SUCCEEDED,
              summary: actionResult.summary,
              correlationId,
            },
            tx,
          );

          return actionResult;
        },
        { timeout: 5000 },
      );

      anySucceeded = true;

      // 4. Post-commit read-only Verification (failure never triggers mutation retry)
      await verifyActionOutcome(
        tenant,
        action.id,
        action.actionName as ActionName,
        targetIds,
        result.output,
        correlationId,
      );
    } catch (err) {
      const classified = classifyFailure(err);

      await prisma.executionAction.update({
        where: { id: action.id },
        data: {
          status: ActionStatus.FAILED,
          attemptCount: { increment: 1 },
          isRetryable: classified.isRetryable,
          errorCode: classified.code,
          errorMessage: classified.message,
          completedAt: new Date(),
        },
      });

      await recordAuditEvent({
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        actorId: tenant.userId,
        action: action.actionName,
        resourceType: 'ExecutionAction',
        resourceId: action.id,
        status: classified.code === ApiErrorCode.FORBIDDEN ? AuditStatus.DENIED : AuditStatus.FAILED,
        summary: `Step ${step.stepOrder} (${action.actionName}) failed: ${classified.message}`,
        correlationId,
      });

      const finalExecStatus = anySucceeded
        ? ExecutionStatus.PARTIALLY_COMPLETED
        : ExecutionStatus.FAILED;
      const finalWorkflowStatus = anySucceeded
        ? WorkflowStatus.PARTIALLY_COMPLETED
        : WorkflowStatus.FAILED;

      await prisma.$transaction([
        prisma.workflowExecution.update({
          where: { id: executionId },
          data: {
            status: finalExecStatus,
            isRetryable: classified.isRetryable,
            errorSummary: classified.message,
            completedAt: new Date(),
          },
        }),
        prisma.workflow.update({
          where: { id: execution.workflowId },
          data: { status: finalWorkflowStatus },
        }),
      ]);

      return getExecutionById(tenant, executionId);
    }
  }

  // All steps succeeded!
  await prisma.$transaction(async (tx) => {
    await tx.workflowExecution.update({
      where: { id: executionId },
      data: {
        status: ExecutionStatus.COMPLETED,
        completedAt: new Date(),
      },
    });
    await tx.workflow.update({
      where: { id: execution.workflowId },
      data: { status: WorkflowStatus.COMPLETED },
    });
    await createNotification(
      {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        userId: tenant.userId,
        type: 'WORKFLOW_COMPLETED',
        title: 'Workflow completed',
        message: `Execution ${executionId.slice(0, 8)} completed successfully.`,
        resourceType: 'WorkflowExecution',
        resourceId: executionId,
      },
      tx,
    );
  });

  return getExecutionById(tenant, executionId);
}

export async function getExecutionById(tenant: TenantContext, executionId: string) {
  const prisma = getPrismaClient();
  const exec = await prisma.workflowExecution.findFirst({
    where: {
      id: executionId,
      organizationId: tenant.organizationId,
      workspaceId: tenant.workspaceId,
    },
    include: {
      workflow: {
        select: { id: true, intentSummary: true, rawCommand: true, status: true, planHash: true },
      },
      actions: { orderBy: { stepOrder: 'asc' } },
    },
  });
  if (!exec) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Workflow execution not found');
  }
  return exec;
}

export async function listExecutions(tenant: TenantContext, page: number, pageSize: number) {
  const prisma = getPrismaClient();
  const where = {
    organizationId: tenant.organizationId,
    workspaceId: tenant.workspaceId,
  };
  const [items, total] = await Promise.all([
    prisma.workflowExecution.findMany({
      where,
      orderBy: { startedAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        workflow: { select: { id: true, intentSummary: true } },
        actions: { orderBy: { stepOrder: 'asc' } },
      },
    }),
    prisma.workflowExecution.count({ where }),
  ]);
  return { items, total };
}
