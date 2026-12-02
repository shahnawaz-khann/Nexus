import { describe, expect, it } from 'vitest';
import {
  ActionStatus,
  ApiErrorCode,
  AuditStatus,
  ExecutionStatus,
  OrgRole,
  VerificationStatus,
  WorkflowStatus,
} from './enums.js';

describe('@nexus/shared enums', () => {
  it('defines all five single-tier RBAC roles', () => {
    expect(Object.values(OrgRole)).toEqual(['OWNER', 'ADMIN', 'MANAGER', 'MEMBER', 'VIEWER']);
  });

  it('distinguishes audit outcomes including verification failure and denial', () => {
    expect(Object.values(AuditStatus)).toEqual([
      'SUCCEEDED',
      'FAILED',
      'VERIFICATION_FAILED',
      'DENIED',
    ]);
  });

  it('includes explicit workflow, execution, action, verification, and error states', () => {
    expect(WorkflowStatus.CLARIFICATION_REQUIRED).toBe('CLARIFICATION_REQUIRED');
    expect(ExecutionStatus.PARTIALLY_COMPLETED).toBe('PARTIALLY_COMPLETED');
    expect(ActionStatus.SUCCEEDED).toBe('SUCCEEDED');
    expect(VerificationStatus.VERIFICATION_FAILED).toBe('VERIFICATION_FAILED');
    expect(ApiErrorCode.PLAN_TAMPERED).toBe('PLAN_TAMPERED');
    expect(ApiErrorCode.STALE_TARGET).toBe('STALE_TARGET');
  });
});
