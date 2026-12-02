import { z } from 'zod';
import {
  ActionName,
  ProjectStatus,
  ReportType,
  RiskLevel,
  TaskPriority,
  TaskStatus,
} from './enums.js';
import { Permission } from './rbac.js';

export interface ActionMetadata {
  name: ActionName;
  description: string;
  requiredPermission: Permission;
  riskLevel: RiskLevel;
  requiresApproval: boolean;
  isMutating: boolean;
}

export const ACTION_CATALOGUE_METADATA: Record<ActionName, ActionMetadata> = {
  [ActionName.TASK_LIST]: {
    name: ActionName.TASK_LIST,
    description: 'List tasks in the workspace matching filters',
    requiredPermission: Permission.TASK_READ,
    riskLevel: RiskLevel.LOW,
    requiresApproval: false,
    isMutating: false,
  },
  [ActionName.TASK_GET]: {
    name: ActionName.TASK_GET,
    description: 'Retrieve a specific task by ID or query',
    requiredPermission: Permission.TASK_READ,
    riskLevel: RiskLevel.LOW,
    requiresApproval: false,
    isMutating: false,
  },
  [ActionName.TASK_CREATE]: {
    name: ActionName.TASK_CREATE,
    description: 'Create a new task in a project',
    requiredPermission: Permission.TASK_CREATE,
    riskLevel: RiskLevel.LOW,
    requiresApproval: false,
    isMutating: true,
  },
  [ActionName.TASK_UPDATE]: {
    name: ActionName.TASK_UPDATE,
    description: 'Update task title, status, priority, or due date',
    requiredPermission: Permission.TASK_UPDATE,
    riskLevel: RiskLevel.MEDIUM,
    requiresApproval: false,
    isMutating: true,
  },
  [ActionName.TASK_ASSIGN]: {
    name: ActionName.TASK_ASSIGN,
    description: 'Assign a task to a workspace/organization member (requires approval)',
    requiredPermission: Permission.TASK_ASSIGN,
    riskLevel: RiskLevel.HIGH,
    requiresApproval: true,
    isMutating: true,
  },
  [ActionName.TASK_COMPLETE]: {
    name: ActionName.TASK_COMPLETE,
    description: 'Mark a task as DONE',
    requiredPermission: Permission.TASK_UPDATE,
    riskLevel: RiskLevel.MEDIUM,
    requiresApproval: false,
    isMutating: true,
  },
  [ActionName.PROJECT_LIST]: {
    name: ActionName.PROJECT_LIST,
    description: 'List projects in the workspace',
    requiredPermission: Permission.PROJECT_READ,
    riskLevel: RiskLevel.LOW,
    requiresApproval: false,
    isMutating: false,
  },
  [ActionName.PROJECT_GET]: {
    name: ActionName.PROJECT_GET,
    description: 'Retrieve a specific project',
    requiredPermission: Permission.PROJECT_READ,
    riskLevel: RiskLevel.LOW,
    requiresApproval: false,
    isMutating: false,
  },
  [ActionName.PROJECT_UPDATE]: {
    name: ActionName.PROJECT_UPDATE,
    description: 'Update project status, name, or due date (requires approval)',
    requiredPermission: Permission.PROJECT_UPDATE,
    riskLevel: RiskLevel.HIGH,
    requiresApproval: true,
    isMutating: true,
  },
  [ActionName.REPORT_GENERATE]: {
    name: ActionName.REPORT_GENERATE,
    description: 'Generate an operational report from live database records',
    requiredPermission: Permission.REPORT_GENERATE,
    riskLevel: RiskLevel.LOW,
    requiresApproval: false,
    isMutating: true,
  },
};

/**
 * Symbolic entity reference emitted by the LLM during Intent Interpretation.
 * Resolved deterministically to concrete DB IDs & versions during Entity Resolution.
 */
export const taskSelectorSchema = z.object({
  taskId: z.string().uuid().optional(),
  titleQuery: z.string().trim().min(1).max(200).optional(),
  overdue: z.boolean().optional(),
  priority: z.enum([TaskPriority.LOW, TaskPriority.MEDIUM, TaskPriority.HIGH, TaskPriority.URGENT]).optional(),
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
  selectMode: z.enum(['EXACT', 'OLDEST', 'NEWEST', 'HIGHEST_PRIORITY']).default('EXACT'),
});

export const userSelectorSchema = z.object({
  userId: z.string().uuid().optional(),
  isCurrentUser: z.boolean().optional(),
  nameOrEmailQuery: z.string().trim().min(1).max(120).optional(),
});

export const projectSelectorSchema = z.object({
  projectId: z.string().uuid().optional(),
  nameQuery: z.string().trim().min(1).max(150).optional(),
  status: z
    .enum([ProjectStatus.PLANNED, ProjectStatus.ACTIVE, ProjectStatus.AT_RISK, ProjectStatus.COMPLETED])
    .optional(),
});

export const intentStepSchema = z.object({
  actionName: z.enum([
    ActionName.TASK_LIST,
    ActionName.TASK_GET,
    ActionName.TASK_CREATE,
    ActionName.TASK_UPDATE,
    ActionName.TASK_ASSIGN,
    ActionName.TASK_COMPLETE,
    ActionName.PROJECT_LIST,
    ActionName.PROJECT_GET,
    ActionName.PROJECT_UPDATE,
    ActionName.REPORT_GENERATE,
  ]),
  rationale: z.string().trim().min(1).max(300),
  taskSelector: taskSelectorSchema.optional(),
  userSelector: userSelectorSchema.optional(),
  projectSelector: projectSelectorSchema.optional(),
  params: z
    .object({
      title: z.string().trim().min(1).max(200).optional(),
      description: z.string().trim().max(5000).optional(),
      status: z.string().optional(),
      priority: z
        .enum([TaskPriority.LOW, TaskPriority.MEDIUM, TaskPriority.HIGH, TaskPriority.URGENT])
        .optional(),
      dueDate: z.string().optional(),
      reportType: z
        .enum([
          ReportType.OVERDUE_TASKS,
          ReportType.PROJECT_STATUS,
          ReportType.TASK_SUMMARY,
          ReportType.OPERATIONAL_ACTIVITY,
        ])
        .optional(),
      reportTitle: z.string().trim().min(1).max(150).optional(),
      overdueOnly: z.boolean().optional(),
    })
    .default({}),
});

export const intentPlanSchema = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('PLAN'),
    intentSummary: z.string().trim().min(2).max(300),
    steps: z.array(intentStepSchema).min(1).max(10),
  }),
  z.object({
    kind: z.literal('AMBIGUOUS'),
    clarificationPrompt: z.string().trim().min(5).max(400),
  }),
  z.object({
    kind: z.literal('UNSUPPORTED'),
    reason: z.string().trim().min(5).max(400),
  }),
]);

export type IntentStep = z.infer<typeof intentStepSchema>;
export type IntentPlan = z.infer<typeof intentPlanSchema>;

export const interpretIntentSchema = z.object({
  command: z.string().trim().min(3).max(1000),
});

export const clarifyWorkflowSchema = z.object({
  selections: z.record(z.string(), z.string().uuid()),
});

export const executeWorkflowSchema = z.object({
  idempotencyKey: z.string().trim().min(8).max(128).optional(),
});

export const approvalDecisionSchema = z.object({
  reason: z.string().trim().max(500).optional(),
});

export const generateReportSchema = z.object({
  type: z.enum([
    ReportType.OVERDUE_TASKS,
    ReportType.PROJECT_STATUS,
    ReportType.TASK_SUMMARY,
    ReportType.OPERATIONAL_ACTIVITY,
  ]),
  title: z.string().trim().min(2).max(150).optional(),
  projectId: z.string().uuid().optional(),
  priority: z
    .enum([TaskPriority.LOW, TaskPriority.MEDIUM, TaskPriority.HIGH, TaskPriority.URGENT])
    .optional(),
});
