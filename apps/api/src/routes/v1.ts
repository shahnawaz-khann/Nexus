import {
  acceptInvitationSchema,
  ApiErrorCode,
  createInvitationSchema,
  createOrgSchema,
  createProjectSchema,
  createTaskCommentSchema,
  createTaskSchema,
  createWorkspaceSchema,
  listProjectsQuerySchema,
  listTasksQuerySchema,
  OrgRole,
  paginationQuerySchema,
  Permission,
  updateMemberRoleSchema,
  updateOrgSchema,
  updateProjectSchema,
  updateTaskSchema,
  updateWorkspaceSchema,
} from '@nexus/shared';
import { Router } from 'express';
import { z } from 'zod';
import { listAuditLogs } from '../core/audit/auditService.js';
import { assertPermission } from '../core/permissions/permissionService.js';
import type { AuthProvider } from '../domain/auth/authProvider.js';
import {
  acceptInvitation,
  createInvitation,
  listOrganizationMembers,
  updateMemberRole,
} from '../domain/members/memberService.js';
import {
  createOrganization,
  getOrganizationById,
  listUserOrganizations,
  updateOrganization,
} from '../domain/organizations/organizationService.js';
import {
  archiveProject,
  createProject,
  getProjectById,
  listProjects,
  updateProject,
} from '../domain/projects/projectService.js';
import {
  addTaskComment,
  archiveTask,
  createTask,
  getTaskById,
  listTasks,
  updateTask,
} from '../domain/tasks/taskService.js';
import {
  createWorkspace,
  listWorkspaces,
  updateWorkspace,
} from '../domain/workspaces/workspaceService.js';
import {
  createRequireAuth,
  requirePermission,
  requireTenantContext,
} from '../middleware/auth.js';
import { AppError } from '../middleware/errorHandler.js';
import { parseWithSchema } from '../middleware/validate.js';

const uuidParamSchema = z.string().uuid('Invalid resource UUID');

export function createV1Router(authProvider: AuthProvider): Router {
  const router = Router();
  const requireAuth = createRequireAuth(authProvider);

  // ---------------------------------------------------------------------------
  // Authenticated Non-Tenant-Scoped Bootstrap Routes
  // ---------------------------------------------------------------------------
  router.get('/me', requireAuth, (req, res) => {
    res.json({ success: true, data: req.authUser });
  });

  router.get('/orgs', requireAuth, async (req, res, next) => {
    try {
      const orgs = await listUserOrganizations(req.authUser!.id);
      res.json({ success: true, data: orgs });
    } catch (err) {
      next(err);
    }
  });

  router.post('/orgs', requireAuth, async (req, res, next) => {
    try {
      const input = parseWithSchema(createOrgSchema, req.body);
      const result = await createOrganization(req.authUser!.id, input, req.correlationId);
      res.status(201).json({ success: true, data: result, message: 'Organization created' });
    } catch (err) {
      next(err);
    }
  });

  router.post('/invitations/accept', requireAuth, async (req, res, next) => {
    try {
      const input = parseWithSchema(acceptInvitationSchema, req.body);
      const member = await acceptInvitation(
        req.authUser!.id,
        req.authUser!.email,
        input.token,
        req.correlationId,
      );
      res.json({ success: true, data: member, message: 'Invitation accepted' });
    } catch (err) {
      next(err);
    }
  });

  // ---------------------------------------------------------------------------
  // Tenant-Scoped Routes (Require X-Organization-Id + X-Workspace-Id)
  // ---------------------------------------------------------------------------
  const tenantRouter = Router();
  tenantRouter.use(requireAuth, requireTenantContext);

  // Organizations (current tenant)
  tenantRouter.get('/org', requirePermission(Permission.ORG_READ), async (req, res, next) => {
    try {
      const org = await getOrganizationById(req.tenant!.organizationId);
      res.json({ success: true, data: org });
    } catch (err) {
      next(err);
    }
  });

  tenantRouter.patch('/org', requirePermission(Permission.ORG_UPDATE), async (req, res, next) => {
    try {
      const input = parseWithSchema(updateOrgSchema, req.body);
      const updated = await updateOrganization(
        req.tenant!.organizationId,
        req.tenant!.userId,
        input,
        req.correlationId,
      );
      res.json({ success: true, data: updated });
    } catch (err) {
      next(err);
    }
  });

  // Workspaces
  tenantRouter.get('/workspaces', requirePermission(Permission.ORG_READ), async (req, res, next) => {
    try {
      const workspaces = await listWorkspaces(req.tenant!.organizationId);
      res.json({ success: true, data: workspaces });
    } catch (err) {
      next(err);
    }
  });

  tenantRouter.post(
    '/workspaces',
    requirePermission(Permission.WORKSPACE_CREATE),
    async (req, res, next) => {
      try {
        const input = parseWithSchema(createWorkspaceSchema, req.body);
        const workspace = await createWorkspace(
          req.tenant!.organizationId,
          req.tenant!.userId,
          input,
          req.correlationId,
        );
        res.status(201).json({ success: true, data: workspace, message: 'Workspace created' });
      } catch (err) {
        next(err);
      }
    },
  );

  tenantRouter.patch(
    '/workspaces/:id',
    requirePermission(Permission.WORKSPACE_UPDATE),
    async (req, res, next) => {
      try {
        const id = parseWithSchema(uuidParamSchema, req.params.id);
        const input = parseWithSchema(updateWorkspaceSchema, req.body);
        const updated = await updateWorkspace(
          req.tenant!.organizationId,
          id,
          req.tenant!.userId,
          input,
          req.correlationId,
        );
        res.json({ success: true, data: updated });
      } catch (err) {
        next(err);
      }
    },
  );

  // Members & Invitations
  tenantRouter.get('/members', requirePermission(Permission.MEMBER_READ), async (req, res, next) => {
    try {
      const members = await listOrganizationMembers(req.tenant!.organizationId);
      res.json({ success: true, data: members });
    } catch (err) {
      next(err);
    }
  });

  tenantRouter.post(
    '/invitations',
    requirePermission(Permission.MEMBER_INVITE),
    async (req, res, next) => {
      try {
        const input = parseWithSchema(createInvitationSchema, req.body);
        const result = await createInvitation(
          req.tenant!.organizationId,
          req.tenant!.userId,
          input,
          req.correlationId,
        );
        res.status(201).json({ success: true, data: result, message: 'Invitation created' });
      } catch (err) {
        next(err);
      }
    },
  );

  tenantRouter.patch(
    '/members/:id/role',
    requirePermission(Permission.MEMBER_UPDATE_ROLE),
    async (req, res, next) => {
      try {
        const id = parseWithSchema(uuidParamSchema, req.params.id);
        const input = parseWithSchema(updateMemberRoleSchema, req.body);
        if (input.role === OrgRole.OWNER && req.tenant!.role !== OrgRole.OWNER) {
          throw new AppError(
            403,
            ApiErrorCode.FORBIDDEN,
            'Only an OWNER can promote another member to OWNER',
          );
        }
        const updated = await updateMemberRole(
          req.tenant!.organizationId,
          req.tenant!.userId,
          id,
          input.role,
          req.correlationId,
        );
        res.json({ success: true, data: updated });
      } catch (err) {
        next(err);
      }
    },
  );

  // Projects
  tenantRouter.get(
    '/projects',
    requirePermission(Permission.PROJECT_READ),
    async (req, res, next) => {
      try {
        const query = parseWithSchema(listProjectsQuerySchema, req.query);
        const { items, total } = await listProjects(req.tenant!, query);
        res.json({
          success: true,
          data: items,
          meta: { page: query.page, pageSize: query.pageSize, total },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  tenantRouter.get(
    '/projects/:id',
    requirePermission(Permission.PROJECT_READ),
    async (req, res, next) => {
      try {
        const id = parseWithSchema(uuidParamSchema, req.params.id);
        const project = await getProjectById(req.tenant!, id);
        res.json({ success: true, data: project });
      } catch (err) {
        next(err);
      }
    },
  );

  tenantRouter.post(
    '/projects',
    requirePermission(Permission.PROJECT_CREATE),
    async (req, res, next) => {
      try {
        const input = parseWithSchema(createProjectSchema, req.body);
        const project = await createProject(req.tenant!, input, req.correlationId);
        res.status(201).json({ success: true, data: project, message: 'Project created' });
      } catch (err) {
        next(err);
      }
    },
  );

  tenantRouter.patch(
    '/projects/:id',
    requirePermission(Permission.PROJECT_UPDATE),
    async (req, res, next) => {
      try {
        const id = parseWithSchema(uuidParamSchema, req.params.id);
        const input = parseWithSchema(updateProjectSchema, req.body);
        const project = await updateProject(req.tenant!, id, input, req.correlationId);
        res.json({ success: true, data: project });
      } catch (err) {
        next(err);
      }
    },
  );

  tenantRouter.delete(
    '/projects/:id',
    requirePermission(Permission.PROJECT_DELETE),
    async (req, res, next) => {
      try {
        const id = parseWithSchema(uuidParamSchema, req.params.id);
        await archiveProject(req.tenant!, id, req.correlationId);
        res.json({ success: true, data: { id, archived: true } });
      } catch (err) {
        next(err);
      }
    },
  );

  // Tasks & Comments
  tenantRouter.get('/tasks', requirePermission(Permission.TASK_READ), async (req, res, next) => {
    try {
      const query = parseWithSchema(listTasksQuerySchema, req.query);
      const { items, total } = await listTasks(req.tenant!, query);
      res.json({
        success: true,
        data: items,
        meta: { page: query.page, pageSize: query.pageSize, total },
      });
    } catch (err) {
      next(err);
    }
  });

  tenantRouter.get(
    '/tasks/:id',
    requirePermission(Permission.TASK_READ),
    async (req, res, next) => {
      try {
        const id = parseWithSchema(uuidParamSchema, req.params.id);
        const task = await getTaskById(req.tenant!, id);
        res.json({ success: true, data: task });
      } catch (err) {
        next(err);
      }
    },
  );

  tenantRouter.post(
    '/tasks',
    requirePermission(Permission.TASK_CREATE),
    async (req, res, next) => {
      try {
        const input = parseWithSchema(createTaskSchema, req.body);
        if (input.assigneeId !== undefined) {
          assertPermission(req.tenant!.role, Permission.TASK_ASSIGN);
        }
        const task = await createTask(req.tenant!, input, req.correlationId);
        res.status(201).json({ success: true, data: task, message: 'Task created' });
      } catch (err) {
        next(err);
      }
    },
  );

  tenantRouter.patch(
    '/tasks/:id',
    requirePermission(Permission.TASK_UPDATE),
    async (req, res, next) => {
      try {
        const id = parseWithSchema(uuidParamSchema, req.params.id);
        const input = parseWithSchema(updateTaskSchema, req.body);
        if (input.assigneeId !== undefined) {
          assertPermission(req.tenant!.role, Permission.TASK_ASSIGN);
        }
        const task = await updateTask(req.tenant!, id, input, req.correlationId);
        res.json({ success: true, data: task });
      } catch (err) {
        next(err);
      }
    },
  );

  tenantRouter.delete(
    '/tasks/:id',
    requirePermission(Permission.TASK_DELETE),
    async (req, res, next) => {
      try {
        const id = parseWithSchema(uuidParamSchema, req.params.id);
        await archiveTask(req.tenant!, id, req.correlationId);
        res.json({ success: true, data: { id, archived: true } });
      } catch (err) {
        next(err);
      }
    },
  );

  tenantRouter.post(
    '/tasks/:id/comments',
    requirePermission(Permission.TASK_UPDATE),
    async (req, res, next) => {
      try {
        const id = parseWithSchema(uuidParamSchema, req.params.id);
        const input = parseWithSchema(createTaskCommentSchema, req.body);
        const comment = await addTaskComment(req.tenant!, id, input.body, req.correlationId);
        res.status(201).json({ success: true, data: comment });
      } catch (err) {
        next(err);
      }
    },
  );

  // Audit Logs (append-only, read-only)
  tenantRouter.get(
    '/audit-logs',
    requirePermission(Permission.AUDIT_READ),
    async (req, res, next) => {
      try {
        const query = parseWithSchema(paginationQuerySchema, req.query);
        const { items, total } = await listAuditLogs(req.tenant!.organizationId, {
          workspaceId: req.tenant!.workspaceId,
          page: query.page,
          pageSize: query.pageSize,
        });
        res.json({
          success: true,
          data: items,
          meta: { page: query.page, pageSize: query.pageSize, total },
        });
      } catch (err) {
        next(err);
      }
    },
  );

  router.use(tenantRouter);
  return router;
}
