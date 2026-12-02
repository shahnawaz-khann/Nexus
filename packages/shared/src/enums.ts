export const OrgRole = {
  OWNER: 'OWNER',
  ADMIN: 'ADMIN',
  MANAGER: 'MANAGER',
  MEMBER: 'MEMBER',
  VIEWER: 'VIEWER',
} as const;
export type OrgRole = (typeof OrgRole)[keyof typeof OrgRole];

export const ProjectStatus = {
  PLANNED: 'PLANNED',
  ACTIVE: 'ACTIVE',
  AT_RISK: 'AT_RISK',
  COMPLETED: 'COMPLETED',
  ARCHIVED: 'ARCHIVED',
} as const;
export type ProjectStatus = (typeof ProjectStatus)[keyof typeof ProjectStatus];

export const TaskStatus = {
  TODO: 'TODO',
  IN_PROGRESS: 'IN_PROGRESS',
  IN_REVIEW: 'IN_REVIEW',
  BLOCKED: 'BLOCKED',
  DONE: 'DONE',
  CANCELLED: 'CANCELLED',
} as const;
export type TaskStatus = (typeof TaskStatus)[keyof typeof TaskStatus];

export const TaskPriority = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  URGENT: 'URGENT',
} as const;
export type TaskPriority = (typeof TaskPriority)[keyof typeof TaskPriority];

export const WorkflowStatus = {
  DRAFT: 'DRAFT',
  CLARIFICATION_REQUIRED: 'CLARIFICATION_REQUIRED',
  VALIDATING: 'VALIDATING',
  AWAITING_APPROVAL: 'AWAITING_APPROVAL',
  READY: 'READY',
  QUEUED: 'QUEUED',
  RUNNING: 'RUNNING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
  PARTIALLY_COMPLETED: 'PARTIALLY_COMPLETED',
} as const;
export type WorkflowStatus = (typeof WorkflowStatus)[keyof typeof WorkflowStatus];

export const ExecutionStatus = {
  QUEUED: 'QUEUED',
  RUNNING: 'RUNNING',
  COMPLETED: 'COMPLETED',
  FAILED: 'FAILED',
  CANCELLED: 'CANCELLED',
  PARTIALLY_COMPLETED: 'PARTIALLY_COMPLETED',
} as const;
export type ExecutionStatus = (typeof ExecutionStatus)[keyof typeof ExecutionStatus];

export const ActionStatus = {
  PENDING: 'PENDING',
  VALIDATING: 'VALIDATING',
  AWAITING_APPROVAL: 'AWAITING_APPROVAL',
  RUNNING: 'RUNNING',
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
  SKIPPED: 'SKIPPED',
} as const;
export type ActionStatus = (typeof ActionStatus)[keyof typeof ActionStatus];

export const VerificationStatus = {
  PENDING: 'PENDING',
  VERIFIED: 'VERIFIED',
  VERIFICATION_FAILED: 'VERIFICATION_FAILED',
} as const;
export type VerificationStatus = (typeof VerificationStatus)[keyof typeof VerificationStatus];

export const ApprovalStatus = {
  PENDING: 'PENDING',
  APPROVED: 'APPROVED',
  REJECTED: 'REJECTED',
} as const;
export type ApprovalStatus = (typeof ApprovalStatus)[keyof typeof ApprovalStatus];

export const RiskLevel = {
  LOW: 'LOW',
  MEDIUM: 'MEDIUM',
  HIGH: 'HIGH',
  CRITICAL: 'CRITICAL',
} as const;
export type RiskLevel = (typeof RiskLevel)[keyof typeof RiskLevel];

export const AuditStatus = {
  SUCCEEDED: 'SUCCEEDED',
  FAILED: 'FAILED',
  VERIFICATION_FAILED: 'VERIFICATION_FAILED',
  DENIED: 'DENIED',
} as const;
export type AuditStatus = (typeof AuditStatus)[keyof typeof AuditStatus];

export const ApiErrorCode = {
  VALIDATION_ERROR: 'VALIDATION_ERROR',
  UNAUTHORIZED: 'UNAUTHORIZED',
  FORBIDDEN: 'FORBIDDEN',
  NOT_FOUND: 'NOT_FOUND',
  CONFLICT: 'CONFLICT',
  STALE_TARGET: 'STALE_TARGET',
  PLAN_TAMPERED: 'PLAN_TAMPERED',
  CLARIFICATION_REQUIRED: 'CLARIFICATION_REQUIRED',
  UNSUPPORTED_INTENT: 'UNSUPPORTED_INTENT',
  AI_PROVIDER_ERROR: 'AI_PROVIDER_ERROR',
  RATE_LIMITED: 'RATE_LIMITED',
  SERVICE_UNAVAILABLE: 'SERVICE_UNAVAILABLE',
  INTERNAL_ERROR: 'INTERNAL_ERROR',
} as const;
export type ApiErrorCode = (typeof ApiErrorCode)[keyof typeof ApiErrorCode];

export const ReportType = {
  OVERDUE_TASKS: 'OVERDUE_TASKS',
  PROJECT_STATUS: 'PROJECT_STATUS',
  TASK_SUMMARY: 'TASK_SUMMARY',
  OPERATIONAL_ACTIVITY: 'OPERATIONAL_ACTIVITY',
} as const;
export type ReportType = (typeof ReportType)[keyof typeof ReportType];

export const ActionName = {
  TASK_LIST: 'task.list',
  TASK_GET: 'task.get',
  TASK_CREATE: 'task.create',
  TASK_UPDATE: 'task.update',
  TASK_ASSIGN: 'task.assign',
  TASK_COMPLETE: 'task.complete',
  PROJECT_LIST: 'project.list',
  PROJECT_GET: 'project.get',
  PROJECT_UPDATE: 'project.update',
  REPORT_GENERATE: 'report.generate',
} as const;
export type ActionName = (typeof ActionName)[keyof typeof ActionName];
