import { ApiErrorCode, AuditStatus, ReportType, TaskPriority, TaskStatus } from '@nexus/shared';
import type { Prisma, PrismaClient } from '@prisma/client';
import { getPrismaClient } from '../../config/db.js';
import { recordAuditEvent } from '../../core/audit/auditService.js';
import type { TenantContext } from '../../middleware/auth.js';
import { AppError } from '../../middleware/errorHandler.js';

type DbExecutor = PrismaClient | Prisma.TransactionClient;

/**
 * Neutralizes CSV formula injection (DDE / Excel / Sheets) by prefixing
 * cells starting with =, +, -, @, tab, or CR with a single quote.
 */
export function sanitizeCsvCell(value: unknown): string {
  const raw = value === null || value === undefined ? '' : String(value);
  const needsPrefix = /^[=+\-@\t\r]/.test(raw) || /^[=+\-@\t\r]/.test(raw.trimStart());
  const safe = needsPrefix ? `'${raw}` : raw;
  if (/[",\n\r]/.test(safe)) {
    return `"${safe.replace(/"/g, '""')}"`;
  }
  return safe;
}

export interface ReportRow {
  [key: string]: string | number | boolean | null;
}

export interface GeneratedReportData {
  type: ReportType;
  generatedAt: string;
  summary: Record<string, number | string>;
  columns: string[];
  rows: ReportRow[];
}

export async function generateReportData(
  tenant: TenantContext,
  input: { type: ReportType; projectId?: string; priority?: TaskPriority },
  db: DbExecutor = getPrismaClient(),
): Promise<GeneratedReportData> {
  const now = new Date();

  if (input.type === ReportType.OVERDUE_TASKS) {
    const tasks = await db.task.findMany({
      where: {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        archivedAt: null,
        dueDate: { lt: now },
        status: { notIn: [TaskStatus.DONE, TaskStatus.CANCELLED] },
        ...(input.projectId ? { projectId: input.projectId } : {}),
        ...(input.priority ? { priority: input.priority } : {}),
      },
      orderBy: [{ dueDate: 'asc' }, { priority: 'desc' }],
      include: {
        project: { select: { name: true } },
        assignee: { select: { name: true, email: true } },
      },
    });

    return {
      type: ReportType.OVERDUE_TASKS,
      generatedAt: now.toISOString(),
      summary: {
        totalOverdueTasks: tasks.length,
        unassignedCount: tasks.filter((t) => !t.assigneeId).length,
      },
      columns: ['id', 'title', 'project', 'priority', 'status', 'dueDate', 'assignee'],
      rows: tasks.map((t) => ({
        id: t.id,
        title: t.title,
        project: t.project.name,
        priority: t.priority,
        status: t.status,
        dueDate: t.dueDate ? t.dueDate.toISOString() : null,
        assignee: t.assignee ? `${t.assignee.name} (${t.assignee.email})` : 'Unassigned',
      })),
    };
  }

  if (input.type === ReportType.PROJECT_STATUS) {
    const projects = await db.project.findMany({
      where: {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        archivedAt: null,
      },
      include: {
        tasks: {
          where: { archivedAt: null },
          select: { id: true, status: true, dueDate: true },
        },
      },
      orderBy: { createdAt: 'desc' },
    });

    const rows: ReportRow[] = projects.map((p) => {
      const openTasks = p.tasks.filter(
        (t) => t.status !== TaskStatus.DONE && t.status !== TaskStatus.CANCELLED,
      );
      const overdueTasks = openTasks.filter((t) => t.dueDate && t.dueDate < now);
      const isBehindSchedule =
        (p.dueDate !== null && p.dueDate < now && p.status !== 'COMPLETED') ||
        p.status === 'AT_RISK' ||
        overdueTasks.length > 0;

      return {
        id: p.id,
        name: p.name,
        status: p.status,
        dueDate: p.dueDate ? p.dueDate.toISOString() : null,
        totalTasks: p.tasks.length,
        openTasks: openTasks.length,
        overdueTasks: overdueTasks.length,
        behindSchedule: isBehindSchedule,
      };
    });

    return {
      type: ReportType.PROJECT_STATUS,
      generatedAt: now.toISOString(),
      summary: {
        totalProjects: projects.length,
        behindScheduleCount: rows.filter((r) => r.behindSchedule === true).length,
      },
      columns: [
        'id',
        'name',
        'status',
        'dueDate',
        'totalTasks',
        'openTasks',
        'overdueTasks',
        'behindSchedule',
      ],
      rows,
    };
  }

  if (input.type === ReportType.OPERATIONAL_ACTIVITY) {
    const logs = await db.auditLog.findMany({
      where: {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
      },
      orderBy: { createdAt: 'desc' },
      take: 100,
      include: { actor: { select: { name: true, email: true } } },
    });

    return {
      type: ReportType.OPERATIONAL_ACTIVITY,
      generatedAt: now.toISOString(),
      summary: {
        totalEvents: logs.length,
        succeededCount: logs.filter((l) => l.status === AuditStatus.SUCCEEDED).length,
        failedCount: logs.filter((l) => l.status === AuditStatus.FAILED).length,
      },
      columns: ['id', 'action', 'resourceType', 'status', 'actor', 'summary', 'createdAt'],
      rows: logs.map((l) => ({
        id: l.id,
        action: l.action,
        resourceType: l.resourceType,
        status: l.status,
        actor: l.actor.email,
        summary: l.summary,
        createdAt: l.createdAt.toISOString(),
      })),
    };
  }

  // TASK_SUMMARY
  const tasks = await db.task.findMany({
    where: {
      organizationId: tenant.organizationId,
      workspaceId: tenant.workspaceId,
      archivedAt: null,
      ...(input.projectId ? { projectId: input.projectId } : {}),
    },
    include: {
      project: { select: { name: true } },
      assignee: { select: { name: true } },
    },
    orderBy: { createdAt: 'desc' },
  });

  return {
    type: ReportType.TASK_SUMMARY,
    generatedAt: now.toISOString(),
    summary: {
      totalTasks: tasks.length,
      doneCount: tasks.filter((t) => t.status === TaskStatus.DONE).length,
      openCount: tasks.filter(
        (t) => t.status !== TaskStatus.DONE && t.status !== TaskStatus.CANCELLED,
      ).length,
    },
    columns: ['id', 'title', 'project', 'status', 'priority', 'assignee', 'dueDate'],
    rows: tasks.map((t) => ({
      id: t.id,
      title: t.title,
      project: t.project.name,
      status: t.status,
      priority: t.priority,
      assignee: t.assignee?.name ?? 'Unassigned',
      dueDate: t.dueDate ? t.dueDate.toISOString() : null,
    })),
  };
}

export async function createAndPersistReport(
  tenant: TenantContext,
  input: { type: ReportType; title?: string; projectId?: string; priority?: TaskPriority },
  correlationId: string,
  db?: DbExecutor,
) {
  const prisma = getPrismaClient();
  const title = input.title ?? `NEXUS ${input.type.replace(/_/g, ' ')} Report`;

  const run = async (tx: DbExecutor) => {
    const data = await generateReportData(tenant, input, tx);
    const report = await tx.report.create({
      data: {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        createdById: tenant.userId,
        type: input.type,
        title,
        filtersJson: {
          ...(input.projectId ? { projectId: input.projectId } : {}),
          ...(input.priority ? { priority: input.priority } : {}),
        } as Prisma.InputJsonValue,
        dataJson: data as unknown as Prisma.InputJsonValue,
      },
    });

    await recordAuditEvent(
      {
        organizationId: tenant.organizationId,
        workspaceId: tenant.workspaceId,
        actorId: tenant.userId,
        action: 'report.generate',
        resourceType: 'Report',
        resourceId: report.id,
        status: AuditStatus.SUCCEEDED,
        summary: `Generated ${input.type} report "${title}" (${data.rows.length} rows)`,
        correlationId,
      },
      tx,
    );

    return report;
  };

  if (db) {
    return run(db);
  }
  return prisma.$transaction((tx) => run(tx));
}

export async function listReports(tenant: TenantContext, page: number, pageSize: number) {
  const prisma = getPrismaClient();
  const where = {
    organizationId: tenant.organizationId,
    workspaceId: tenant.workspaceId,
  };
  const [items, total] = await Promise.all([
    prisma.report.findMany({
      where,
      orderBy: { createdAt: 'desc' },
      skip: (page - 1) * pageSize,
      take: pageSize,
      include: { createdBy: { select: { id: true, name: true, email: true } } },
    }),
    prisma.report.count({ where }),
  ]);
  return { items, total };
}

export async function exportReportCsv(tenant: TenantContext, reportId: string) {
  const prisma = getPrismaClient();
  const report = await prisma.report.findFirst({
    where: {
      id: reportId,
      organizationId: tenant.organizationId,
      workspaceId: tenant.workspaceId,
    },
  });
  if (!report) {
    throw new AppError(404, ApiErrorCode.NOT_FOUND, 'Report not found');
  }

  const data = report.dataJson as unknown as GeneratedReportData;
  const headerLine = data.columns.map((c) => sanitizeCsvCell(c)).join(',');
  const bodyLines = data.rows.map((row) =>
    data.columns.map((col) => sanitizeCsvCell(row[col])).join(','),
  );
  return {
    filename: `${report.type.toLowerCase()}-${report.id.slice(0, 8)}.csv`,
    csv: [headerLine, ...bodyLines].join('\n'),
  };
}
