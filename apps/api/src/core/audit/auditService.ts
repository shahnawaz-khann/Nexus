import type { AuditStatus } from '@nexus/shared';
import type { Prisma, PrismaClient } from '@prisma/client';
import { getPrismaClient } from '../../config/db.js';

export interface CreateAuditEntryInput {
  organizationId: string;
  workspaceId?: string | null;
  actorId: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  status: AuditStatus;
  summary: string;
  metadata?: Record<string, unknown>;
  correlationId: string;
}

type DbExecutor = PrismaClient | Prisma.TransactionClient;

/**
 * Append-only AuditLog writer. Application code must never update or delete audit rows.
 */
export async function recordAuditEvent(
  input: CreateAuditEntryInput,
  db: DbExecutor = getPrismaClient(),
): Promise<void> {
  await db.auditLog.create({
    data: {
      organizationId: input.organizationId,
      workspaceId: input.workspaceId ?? null,
      actorId: input.actorId,
      action: input.action,
      resourceType: input.resourceType,
      resourceId: input.resourceId ?? null,
      status: input.status,
      summary: input.summary,
      metadataJson: input.metadata ? (input.metadata as Prisma.InputJsonValue) : undefined,
      correlationId: input.correlationId,
    },
  });
}

export async function listAuditLogs(
  organizationId: string,
  options: { workspaceId?: string; page: number; pageSize: number },
) {
  const prisma = getPrismaClient();
  const where: Prisma.AuditLogWhereInput = {
    organizationId,
    ...(options.workspaceId ? { workspaceId: options.workspaceId } : {}),
  };

  const [items, total] = await Promise.all([
    prisma.auditLog.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (options.page - 1) * options.pageSize,
      take: options.pageSize,
      include: {
        actor: {
          select: { id: true, name: true, email: true },
        },
      },
    }),
    prisma.auditLog.count({ where }),
  ]);

  return { items, total };
}
