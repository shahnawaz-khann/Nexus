import { ApiErrorCode, OrgRole, Permission } from '@nexus/shared';
import type { NextFunction, Request, Response } from 'express';
import { getPrismaClient } from '../config/db.js';
import { assertPermission } from '../core/permissions/permissionService.js';
import type { AuthProvider } from '../domain/auth/authProvider.js';
import { resolveAndSyncUserProfile } from '../domain/auth/userProfileService.js';
import { AppError } from './errorHandler.js';

export interface AuthUser {
  id: string;
  clerkUserId: string;
  email: string;
  emailVerified: boolean;
  name: string;
}

export interface TenantContext {
  organizationId: string;
  workspaceId: string;
  role: OrgRole;
  userId: string;
}

declare global {
  namespace Express {
    interface Request {
      authUser?: AuthUser;
      tenant?: TenantContext;
    }
  }
}

export function createRequireAuth(authProvider: AuthProvider) {
  return async (req: Request, _res: Response, next: NextFunction): Promise<void> => {
    try {
      const header = req.header('authorization');
      if (!header || !header.startsWith('Bearer ')) {
        throw new AppError(401, ApiErrorCode.UNAUTHORIZED, 'Missing Bearer authorization header');
      }

      const token = header.slice('Bearer '.length).trim();
      if (!token) {
        throw new AppError(401, ApiErrorCode.UNAUTHORIZED, 'Empty Bearer token');
      }

      const subject = await authProvider.verifyBearerToken(token);
      const profile = await resolveAndSyncUserProfile(subject, authProvider);

      req.authUser = {
        id: profile.id,
        clerkUserId: profile.clerkUserId,
        email: profile.email,
        emailVerified: profile.emailVerified,
        name: profile.name,
      };
      next();
    } catch (err) {
      next(err);
    }
  };
}

const uuidRegex = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function requireTenantContext(
  req: Request,
  _res: Response,
  next: NextFunction,
): Promise<void> {
  try {
    if (!req.authUser) {
      throw new AppError(401, ApiErrorCode.UNAUTHORIZED, 'Authentication required');
    }

    const organizationId = req.header('x-organization-id')?.trim();
    const workspaceId = req.header('x-workspace-id')?.trim();

    if (!organizationId || !uuidRegex.test(organizationId)) {
      throw new AppError(
        400,
        ApiErrorCode.VALIDATION_ERROR,
        'Valid X-Organization-Id header is required',
      );
    }

    if (!workspaceId || !uuidRegex.test(workspaceId)) {
      throw new AppError(
        400,
        ApiErrorCode.VALIDATION_ERROR,
        'Valid X-Workspace-Id header is required',
      );
    }

    const prisma = getPrismaClient();
    const [membership, workspace] = await Promise.all([
      prisma.organizationMember.findUnique({
        where: {
          organizationId_userId: {
            organizationId,
            userId: req.authUser.id,
          },
        },
        include: {
          organization: {
            select: { archivedAt: true },
          },
        },
      }),
      prisma.workspace.findFirst({
        where: {
          id: workspaceId,
          organizationId,
          archivedAt: null,
        },
        select: { id: true },
      }),
    ]);

    if (!membership || membership.organization.archivedAt !== null) {
      throw new AppError(
        403,
        ApiErrorCode.FORBIDDEN,
        'You do not have access to this organization',
      );
    }

    if (!workspace) {
      throw new AppError(
        403,
        ApiErrorCode.FORBIDDEN,
        'Workspace not found or does not belong to this organization',
      );
    }

    req.tenant = {
      organizationId,
      workspaceId,
      role: membership.role as OrgRole,
      userId: req.authUser.id,
    };
    next();
  } catch (err) {
    next(err);
  }
}

export function requirePermission(permission: Permission) {
  return (req: Request, _res: Response, next: NextFunction): void => {
    try {
      if (!req.tenant) {
        throw new AppError(403, ApiErrorCode.FORBIDDEN, 'Tenant context is required');
      }
      assertPermission(req.tenant.role, permission);
      next();
    } catch (err) {
      next(err);
    }
  };
}
