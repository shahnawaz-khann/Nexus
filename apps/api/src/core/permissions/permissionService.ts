import { ApiErrorCode, hasPermission, OrgRole, Permission } from '@nexus/shared';
import { AppError } from '../../middleware/errorHandler.js';

export function assertPermission(role: OrgRole, permission: Permission): void {
  if (!hasPermission(role, permission)) {
    throw new AppError(
      403,
      ApiErrorCode.FORBIDDEN,
      `Role ${role} does not have permission ${permission}`,
    );
  }
}
