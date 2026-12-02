import type { Prisma, PrismaClient } from '@prisma/client';
import { getPrismaClient } from '../../config/db.js';

type DbExecutor = PrismaClient | Prisma.TransactionClient;

export async function createNotification(
  input: {
    organizationId: string;
    workspaceId?: string | null;
    userId: string;
    type: string;
    title: string;
    message: string;
    resourceType?: string;
    resourceId?: string;
  },
  db: DbExecutor = getPrismaClient(),
) {
  return db.notification.create({
    data: {
      organizationId: input.organizationId,
      workspaceId: input.workspaceId ?? null,
      userId: input.userId,
      type: input.type,
      title: input.title,
      message: input.message,
      resourceType: input.resourceType ?? null,
      resourceId: input.resourceId ?? null,
    },
  });
}

export async function listUserNotifications(organizationId: string, userId: string) {
  const prisma = getPrismaClient();
  return prisma.notification.findMany({
    where: { organizationId, userId },
    orderBy: { createdAt: 'desc' },
    take: 50,
  });
}

export async function markNotificationRead(
  organizationId: string,
  userId: string,
  notificationId: string,
) {
  const prisma = getPrismaClient();
  return prisma.notification.updateMany({
    where: { id: notificationId, organizationId, userId, readAt: null },
    data: { readAt: new Date() },
  });
}
