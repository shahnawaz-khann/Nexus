import crypto from 'node:crypto';
import {
  ApiErrorCode,
  ApprovalStatus,
  AuditStatus,
  type IntentPlan,
  type IntentStep,
  intentStepSchema,
  type Permission,
  WorkflowStatus,
} from '@nexus/shared';
import type { Prisma } from '@prisma/client';
import { z } from 'zod';
import { getPrismaClient } from '../../config/db.js';
import { recordAuditEvent } from '../../core/audit/auditService.js';
import { assertPermission } from '../../core/permissions/permissionService.js';
import type { TenantContext } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';
import {
  resolveWorkflowEntities,
  type ResolvedStepSpec,
} from '../entity-resolution/entityResolver.js';

export function canonicalJson(value: unknown): string {
  if (value === null || typeof value !== 'object') {
    return JSON.stringify(value);
  }
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalJson(item)).join(',')}]`;
  }
  const obj = value as Record<string, unknown>;
  const keys = Object.keys(obj).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${canonicalJson(obj[k])}`).join(',')}}`;
}

export function computePlanHash(steps: ResolvedStepSpec[]): string {
  const normalized = steps.map((s) => ({
    stepOrder: s.stepOrder,
    actionName: s.actionName,
    inputParams: s.inputParams,
    targetIds: s.targetIds,
    targetVersions: s.targetVersions,
    requiredPermission: s.requiredPermission,
    riskLevel: s.riskLevel,
    requiresApproval: s.requiresApproval,
  }));
  return crypto.createHash('sha256').update(canonicalJson(normalized)).digest('hex');
}

export async function createWorkflowFromIntent(
  tenant: TenantContext,
  rawCommand: string,
  plan: IntentPlan,
  correlationId: string,
) {
  const prisma = getPrismaClient();

  if (plan.kind === 'UNSUPPORTED') {
    await recordAuditEvent({
      organizationId: tenant.organizationId,
      workspaceId: tenant.workspaceId,
      actorId: tenant.userId,
      action: 'intent.interpret',
      resourceType: 'Workflow',
      status: AuditStatus.DENIED,
      summary: `Unsupported intent rejected: ${plan.reason}`,
      correlationId,
    });
    throw new AppError(422, ApiErrorCode.UNSUPPORTED_INTENT, plan.reason);
  }

  if (plan.kind === 'AMBIGUOUS') {
    const workflow = await prisma.workflow.create({
      data: {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        createdById: tenant.userId,
        rawCommand,
        intentSummary: 'Clarification required',
        planHash: 'PENDING_CLARIFICATION',
        status: WorkflowStatus.CLARIFICATION_REQUIRED,
        clarificationPrompt: plan.clarificationPrompt,
      },
      include: { steps: true, approvals: true },
    });
    return workflow;
  }

  const resolution = await resolveWorkflowEntities(tenant, plan.steps);

  if (resolution.status === 'CLARIFICATION_REQUIRED') {
    return prisma.workflow.create({
      data: {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        createdById: tenant.userId,
        rawCommand,
        intentSummary: plan.intentSummary,
        planHash: 'PENDING_CLARIFICATION',
        status: WorkflowStatus.CLARIFICATION_REQUIRED,
        clarificationPrompt: resolution.prompt,
        clarificationOptionsJson: resolution.questions as unknown as Prisma.InputJsonValue,
        rawPlanJson: plan.steps as unknown as Prisma.InputJsonValue,
      },
      include: { steps: true, approvals: true },
    });
  }

  return persistResolvedWorkflow(
    tenant,
    rawCommand,
    plan.intentSummary,
    resolution.steps,
    correlationId,
  );
}

async function persistResolvedWorkflow(
  tenant: TenantContext,
  rawCommand: string,
  intentSummary: string,
  resolvedSteps: ResolvedStepSpec[],
  correlationId: string,
) {
  const prisma = getPrismaClient();

  // Pre-flight permission check for every step
  try {
    for (const step of resolvedSteps) {
      assertPermission(tenant.role, step.requiredPermission as Permission);
    }
  } catch (err) {
    await recordAuditEvent({
      organizationId: tenant.organizationId,
      workspaceId: tenant.workspaceId,
      actorId: tenant.userId,
      action: 'workflow.plan',
      resourceType: 'Workflow',
      status: AuditStatus.DENIED,
      summary: `Permission denied while planning workflow: ${intentSummary}`,
      correlationId,
    });
    throw err;
  }

  const planHash = computePlanHash(resolvedSteps);
  const needsApproval = resolvedSteps.some((s) => s.requiresApproval);
  const status = needsApproval ? WorkflowStatus.AWAITING_APPROVAL : WorkflowStatus.READY;

  return prisma.$transaction(async (tx) => {
    const workflow = await tx.workflow.create({
      data: {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        createdById: tenant.userId,
        rawCommand,
        intentSummary,
        planHash,
        status,
        steps: {
          create: resolvedSteps.map((s) => ({
            stepOrder: s.stepOrder,
            actionName: s.actionName,
            rationale: s.rationale,
            inputParamsJson: s.inputParams as Prisma.InputJsonValue,
            targetIdsJson: s.targetIds as Prisma.InputJsonValue,
            targetVersionJson: s.targetVersions as Prisma.InputJsonValue,
            requiredPermission: s.requiredPermission,
            riskLevel: s.riskLevel,
            requiresApproval: s.requiresApproval,
          })),
        },
        ...(needsApproval
          ? {
              approvals: {
                create: {
                  planHash,
                  requestedById: tenant.userId,
                  status: ApprovalStatus.PENDING,
                },
              },
            }
          : {}),
      },
      include: {
        steps: { orderBy: { stepOrder: 'asc' } },
        approvals: { orderBy: { createdAt: 'desc' } },
      },
    });

    await recordAuditEvent(
      {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        actorId: tenant.userId,
        action: 'workflow.plan',
        resourceType: 'Workflow',
        resourceId: workflow.id,
        status: AuditStatus.SUCCEEDED,
        summary: `Planned workflow "${intentSummary}" (${resolvedSteps.length} steps, status: ${status})`,
        correlationId,
      },
      tx,
    );

    return workflow;
  });
}

export async function clarifyWorkflow(
  tenant: TenantContext,
  workflowId: string,
  selections: Record<string, string>,
  correlationId: string,
) {
  const prisma = getPrismaClient();
  const workflow = await prisma.workflow.findFirst({
    where: {
      id: workflowId,
      organizationId: tenant.organizationId,
      workspaceId: tenant.workspaceId,
    },
  });

  if (!workflow) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Workflow not found');
  }
  if (workflow.status !== WorkflowStatus.CLARIFICATION_REQUIRED) {
    throw new AppError(409, ApiErrorCode.CONFLICT, 'Workflow is not awaiting clarification');
  }
  if (!workflow.rawPlanJson) {
    throw new AppError(409, ApiErrorCode.CONFLICT, 'Workflow has no stored plan to clarify');
  }

  const rawSteps: IntentStep[] = z.array(intentStepSchema).parse(workflow.rawPlanJson);
  const resolution = await resolveWorkflowEntities(tenant, rawSteps, selections);

  if (resolution.status === 'CLARIFICATION_REQUIRED') {
    return prisma.workflow.update({
      where: { id: workflow.id },
      data: {
        clarificationPrompt: resolution.prompt,
        clarificationOptionsJson: resolution.questions as unknown as Prisma.InputJsonValue,
      },
      include: { steps: true, approvals: true },
    });
  }

  // Re-verify permissions
  for (const step of resolution.steps) {
    assertPermission(tenant.role, step.requiredPermission as Permission);
  }

  const planHash = computePlanHash(resolution.steps);
  const needsApproval = resolution.steps.some((s) => s.requiresApproval);
  const nextStatus = needsApproval ? WorkflowStatus.AWAITING_APPROVAL : WorkflowStatus.READY;

  return prisma.$transaction(async (tx) => {
    await tx.workflowStep.deleteMany({ where: { workflowId: workflow.id } });

    const updated = await tx.workflow.update({
      where: { id: workflow.id },
      data: {
        planHash,
        status: nextStatus,
        clarificationPrompt: null,
        clarificationOptionsJson: undefined,
        steps: {
          create: resolution.steps.map((s) => ({
            stepOrder: s.stepOrder,
            actionName: s.actionName,
            rationale: s.rationale,
            inputParamsJson: s.inputParams as Prisma.InputJsonValue,
            targetIdsJson: s.targetIds as Prisma.InputJsonValue,
            targetVersionJson: s.targetVersions as Prisma.InputJsonValue,
            requiredPermission: s.requiredPermission,
            riskLevel: s.riskLevel,
            requiresApproval: s.requiresApproval,
          })),
        },
        ...(needsApproval
          ? {
              approvals: {
                create: {
                  planHash,
                  requestedById: tenant.userId,
                  status: ApprovalStatus.PENDING,
                },
              },
            }
          : {}),
      },
      include: {
        steps: { orderBy: { stepOrder: 'asc' } },
        approvals: { orderBy: { createdAt: 'desc' } },
      },
    });

    await recordAuditEvent(
      {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        actorId: tenant.userId,
        action: 'workflow.clarify',
        resourceType: 'Workflow',
        resourceId: workflow.id,
        status: AuditStatus.SUCCEEDED,
        summary: `Clarified workflow "${workflow.intentSummary}" -> ${nextStatus}`,
        correlationId,
      },
      tx,
    );

    return updated;
  });
}

export async function listWorkflows(
  tenant: TenantContext,
  page: number,
  pageSize: number,
) {
  const prisma = getPrismaClient();
  const where = {
    organizationId: tenant.organizationId,
    workspaceId: tenant.workspaceId,
  };
  const [items, total] = await Promise.all([
    prisma.workflow.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: {
        steps: { orderBy: { stepOrder: 'asc' } },
        approvals: { orderBy: { createdAt: 'desc' } },
      },
    }),
    prisma.workflow.count({ where }),
  ]);
  return { items, total };
}

export async function getWorkflowById(tenant: TenantContext, workflowId: string) {
  const prisma = getPrismaClient();
  const workflow = await prisma.workflow.findFirst({
    where: {
      id: workflowId,
      organizationId: tenant.organizationId,
      workspaceId: tenant.workspaceId,
    },
    include: {
      steps: { orderBy: { stepOrder: 'asc' } },
      approvals: { orderBy: { createdAt: 'desc' } },
      executions: { orderBy: { startedAt: 'desc' }, take: 5 },
    },
  });
  if (!workflow) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Workflow not found');
  }
  return workflow;
}
