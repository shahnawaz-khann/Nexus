import { describe, expect, it } from 'vitest';
import { OrgRole } from './enums.js';
import { hasPermission, Permission } from './rbac.js';

describe('RBAC Matrix', () => {
  it('grants VIEWER only read permissions', () => {
    expect(hasPermission(OrgRole.VIEWER, Permission.TASK_READ)).toBe(true);
    expect(hasPermission(OrgRole.VIEWER, Permission.PROJECT_READ)).toBe(true);
    expect(hasPermission(OrgRole.VIEWER, Permission.TASK_CREATE)).toBe(false);
    expect(hasPermission(OrgRole.VIEWER, Permission.AUDIT_READ)).toBe(false);
  });

  it('grants MEMBER task create/update but not task assign or delete', () => {
    expect(hasPermission(OrgRole.MEMBER, Permission.TASK_CREATE)).toBe(true);
    expect(hasPermission(OrgRole.MEMBER, Permission.TASK_UPDATE)).toBe(true);
    expect(hasPermission(OrgRole.MEMBER, Permission.TASK_ASSIGN)).toBe(false);
    expect(hasPermission(OrgRole.MEMBER, Permission.TASK_DELETE)).toBe(false);
    expect(hasPermission(OrgRole.MEMBER, Permission.WORKSPACE_CREATE)).toBe(false);
  });

  it('grants MANAGER task assign/delete and audit read, but not workspace/member admin', () => {
    expect(hasPermission(OrgRole.MANAGER, Permission.TASK_ASSIGN)).toBe(true);
    expect(hasPermission(OrgRole.MANAGER, Permission.TASK_DELETE)).toBe(true);
    expect(hasPermission(OrgRole.MANAGER, Permission.AUDIT_READ)).toBe(true);
    expect(hasPermission(OrgRole.MANAGER, Permission.MEMBER_INVITE)).toBe(false);
    expect(hasPermission(OrgRole.MANAGER, Permission.ORG_UPDATE)).toBe(false);
  });

  it('grants ADMIN and OWNER workspace and member management', () => {
    expect(hasPermission(OrgRole.ADMIN, Permission.WORKSPACE_CREATE)).toBe(true);
    expect(hasPermission(OrgRole.ADMIN, Permission.MEMBER_INVITE)).toBe(true);
    expect(hasPermission(OrgRole.OWNER, Permission.ORG_UPDATE)).toBe(true);
  });
});
