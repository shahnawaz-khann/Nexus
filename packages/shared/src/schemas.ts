import { z } from 'zod';
import { OrgRole, ProjectStatus, TaskPriority, TaskStatus } from './enums.js';

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(20),
});

export const createOrgSchema = z.object({
  name: z.string().trim().min(2).max(100),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/, 'Slug must contain lowercase letters, numbers, and hyphens only'),
  defaultWorkspaceName: z.string().trim().min(2).max(100).default('General'),
});

export const updateOrgSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
});

export const createWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(100),
  slug: z
    .string()
    .trim()
    .min(2)
    .max(60)
    .regex(/^[a-z0-9-]+$/, 'Slug must contain lowercase letters, numbers, and hyphens only'),
});

export const updateWorkspaceSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
});

export const createInvitationSchema = z.object({
  email: z.string().trim().email(),
  role: z.enum([OrgRole.ADMIN, OrgRole.MANAGER, OrgRole.MEMBER, OrgRole.VIEWER]),
});

export const acceptInvitationSchema = z.object({
  token: z.string().min(10),
});

export const updateMemberRoleSchema = z.object({
  role: z.enum([OrgRole.OWNER, OrgRole.ADMIN, OrgRole.MANAGER, OrgRole.MEMBER, OrgRole.VIEWER]),
});

export const createProjectSchema = z.object({
  name: z.string().trim().min(2).max(150),
  description: z.string().trim().max(2000).optional(),
  status: z
    .enum([ProjectStatus.PLANNED, ProjectStatus.ACTIVE, ProjectStatus.AT_RISK, ProjectStatus.COMPLETED])
    .default(ProjectStatus.ACTIVE),
  dueDate: z.string().datetime().optional(),
});

export const updateProjectSchema = z.object({
  name: z.string().trim().min(2).max(150).optional(),
  description: z.string().trim().max(2000).nullable().optional(),
  status: z
    .enum([
      ProjectStatus.PLANNED,
      ProjectStatus.ACTIVE,
      ProjectStatus.AT_RISK,
      ProjectStatus.COMPLETED,
      ProjectStatus.ARCHIVED,
    ])
    .optional(),
  dueDate: z.string().datetime().nullable().optional(),
  expectedVersion: z.number().int().min(1),
});

export const listProjectsQuerySchema = paginationQuerySchema.extend({
  status: z
    .enum([
      ProjectStatus.PLANNED,
      ProjectStatus.ACTIVE,
      ProjectStatus.AT_RISK,
      ProjectStatus.COMPLETED,
      ProjectStatus.ARCHIVED,
    ])
    .optional(),
  search: z.string().trim().max(100).optional(),
});

export const createTaskSchema = z.object({
  projectId: z.string().uuid(),
  title: z.string().trim().min(2).max(200),
  description: z.string().trim().max(5000).optional(),
  status: z
    .enum([
      TaskStatus.TODO,
      TaskStatus.IN_PROGRESS,
      TaskStatus.IN_REVIEW,
      TaskStatus.BLOCKED,
      TaskStatus.DONE,
      TaskStatus.CANCELLED,
    ])
    .default(TaskStatus.TODO),
  priority: z
    .enum([TaskPriority.LOW, TaskPriority.MEDIUM, TaskPriority.HIGH, TaskPriority.URGENT])
    .default(TaskPriority.MEDIUM),
  dueDate: z.string().datetime().optional(),
  assigneeId: z.string().uuid().optional(),
});

export const updateTaskSchema = z.object({
  title: z.string().trim().min(2).max(200).optional(),
  description: z.string().trim().max(5000).nullable().optional(),
  status: z
    .enum([
      TaskStatus.TODO,
      TaskStatus.IN_PROGRESS,
      TaskStatus.IN_REVIEW,
      TaskStatus.BLOCKED,
      TaskStatus.DONE,
      TaskStatus.CANCELLED,
    ])
    .optional(),
  priority: z
    .enum([TaskPriority.LOW, TaskPriority.MEDIUM, TaskPriority.HIGH, TaskPriority.URGENT])
    .optional(),
  dueDate: z.string().datetime().nullable().optional(),
  assigneeId: z.string().uuid().nullable().optional(),
  expectedVersion: z.number().int().min(1),
});

export const listTasksQuerySchema = paginationQuerySchema.extend({
  projectId: z.string().uuid().optional(),
  status: z
    .enum([
      TaskStatus.TODO,
      TaskStatus.IN_PROGRESS,
      TaskStatus.IN_REVIEW,
      TaskStatus.BLOCKED,
      TaskStatus.DONE,
      TaskStatus.CANCELLED,
    ])
    .optional(),
  priority: z
    .enum([TaskPriority.LOW, TaskPriority.MEDIUM, TaskPriority.HIGH, TaskPriority.URGENT])
    .optional(),
  assigneeId: z.string().uuid().optional(),
  overdue: z
    .enum(['true', 'false'])
    .transform((v) => v === 'true')
    .optional(),
  search: z.string().trim().max(100).optional(),
});

export const createTaskCommentSchema = z.object({
  body: z.string().trim().min(1).max(2000),
});
