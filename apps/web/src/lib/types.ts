import type {
  ActionStatus,
  ApprovalStatus,
  AuditStatus,
  ExecutionStatus,
  OrgRole,
  ProjectStatus,
  ReportType,
  RiskLevel,
  TaskPriority,
  TaskStatus,
  VerificationStatus,
  WorkflowStatus,
} from '@nexus/shared';

export interface UserProfileDto {
  id: string;
  clerkUserId: string;
  email: string;
  name: string;
}

export interface WorkspaceDto {
  id: string;
  organizationId: string;
  name: string;
  slug: string;
  createdAt: string;
}

export interface OrganizationDto {
  id: string;
  name: string;
  slug: string;
  role: OrgRole;
  workspaces: WorkspaceDto[];
  createdAt: string;
}

export interface MemberDto {
  id: string;
  organizationId: string;
  userId: string;
  role: OrgRole;
  createdAt: string;
  user: {
    id: string;
    email: string;
    name: string;
    avatarUrl?: string | null;
  };
}

export interface ProjectDto {
  id: string;
  organizationId: string;
  workspaceId: string;
  name: string;
  description?: string | null;
  status: ProjectStatus;
  dueDate?: string | null;
  ownerId: string;
  version: number;
  createdAt: string;
  updatedAt: string;
  owner?: { id: string; name: string; email: string };
  _count?: { tasks: number };
}

export interface TaskCommentDto {
  id: string;
  taskId: string;
  body: string;
  createdAt: string;
  author: { id: string; name: string; email: string };
}

export interface TaskDto {
  id: string;
  organizationId: string;
  workspaceId: string;
  projectId: string;
  title: string;
  description?: string | null;
  status: TaskStatus;
  priority: TaskPriority;
  dueDate?: string | null;
  assigneeId?: string | null;
  creatorId: string;
  completedAt?: string | null;
  version: number;
  createdAt: string;
  updatedAt: string;
  project?: { id: string; name: string };
  assignee?: { id: string; name: string; email: string } | null;
  creator?: { id: string; name: string; email: string };
  comments?: TaskCommentDto[];
}

export interface WorkflowStepDto {
  id: string;
  workflowId: string;
  stepOrder: number;
  actionName: string;
  rationale: string;
  inputParamsJson: Record<string, unknown>;
  targetIdsJson: Record<string, string>;
  targetVersionJson: Record<string, number>;
  requiredPermission: string;
  riskLevel: RiskLevel;
  requiresApproval: boolean;
}

export interface ApprovalDto {
  id: string;
  organizationId: string;
  workspaceId: string;
  workflowId: string;
  planHash: string;
  requestedById: string;
  decidedById?: string | null;
  status: ApprovalStatus;
  reason?: string | null;
  decidedAt?: string | null;
  createdAt: string;
  workflow?: {
    id: string;
    intentSummary: string;
    rawCommand: string;
    status: WorkflowStatus;
    planHash: string;
  };
  requestedBy?: { id: string; name: string; email: string };
  decidedBy?: { id: string; name: string; email: string } | null;
}

export interface ClarificationQuestionDto {
  key: string;
  entityType: 'Task' | 'User' | 'Project';
  prompt: string;
  candidates: Array<{ id: string; label: string; subtitle?: string }>;
}

export interface ExecutionActionDto {
  id: string;
  executionId: string;
  workflowStepId: string;
  stepOrder: number;
  actionName: string;
  status: ActionStatus;
  inputJson: Record<string, unknown>;
  outputJson?: Record<string, unknown> | null;
  verificationStatus: VerificationStatus;
  verificationDetail?: string | null;
  attemptCount: number;
  isRetryable: boolean;
  errorCode?: string | null;
  errorMessage?: string | null;
  startedAt?: string | null;
  completedAt?: string | null;
}

export interface WorkflowExecutionDto {
  id: string;
  workflowId: string;
  organizationId: string;
  workspaceId: string;
  triggeredById: string;
  idempotencyKey: string;
  status: ExecutionStatus;
  isRetryable: boolean;
  errorSummary?: string | null;
  startedAt: string;
  completedAt?: string | null;
  workflow?: {
    id: string;
    intentSummary: string;
    rawCommand?: string;
    status?: WorkflowStatus;
    planHash?: string;
  };
  actions: ExecutionActionDto[];
}

export interface WorkflowDto {
  id: string;
  organizationId: string;
  workspaceId: string;
  createdById: string;
  rawCommand: string;
  intentSummary: string;
  planHash: string;
  status: WorkflowStatus;
  clarificationPrompt?: string | null;
  clarificationOptionsJson?: ClarificationQuestionDto[] | null;
  createdAt: string;
  updatedAt: string;
  steps: WorkflowStepDto[];
  approvals: ApprovalDto[];
  executions?: WorkflowExecutionDto[];
}

export interface AuditLogDto {
  id: string;
  organizationId: string;
  workspaceId?: string | null;
  actorId: string;
  action: string;
  resourceType: string;
  resourceId?: string | null;
  status: AuditStatus;
  summary: string;
  correlationId: string;
  createdAt: string;
  actor?: { id: string; name: string; email: string };
}

export interface ReportDto {
  id: string;
  organizationId: string;
  workspaceId: string;
  createdById: string;
  type: ReportType;
  title: string;
  dataJson: {
    type: ReportType;
    generatedAt: string;
    summary: Record<string, string | number>;
    columns: string[];
    rows: Array<Record<string, string | number | boolean | null>>;
  };
  createdAt: string;
  createdBy?: { id: string; name: string; email: string };
}

export interface NotificationDto {
  id: string;
  type: string;
  title: string;
  message: string;
  readAt?: string | null;
  resourceType?: string | null;
  resourceId?: string | null;
  createdAt: string;
}

export interface ActionCapabilityDto {
  name: string;
  description: string;
  requiredPermission: string;
  riskLevel: RiskLevel;
  requiresApproval: boolean;
  isMutating: boolean;
}
