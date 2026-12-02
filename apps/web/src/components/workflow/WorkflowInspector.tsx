'use client';

import {
  ApprovalStatus,
  ExecutionStatus,
  Permission,
  WorkflowStatus,
} from '@nexus/shared';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  ExternalLink,
  Play,
  RefreshCw,
  ShieldAlert,
  XCircle,
} from 'lucide-react';
import Link from 'next/link';
import React, { useState } from 'react';
import { apiFetch, ApiClientError } from '../../lib/api';
import { useNexusAuth } from '../../lib/auth-context';
import { useTenant } from '../../lib/tenant-context';
import type { WorkflowDto, WorkflowExecutionDto } from '../../lib/types';
import { Button, Card, ErrorBanner, StatusPill } from '../ui/primitives';

export function WorkflowInspector({
  workflow,
  initialExecution,
  onWorkflowUpdated,
}: {
  workflow: WorkflowDto;
  initialExecution?: WorkflowExecutionDto | null;
  onWorkflowUpdated: (wf: WorkflowDto) => void;
}) {
  const { getToken } = useNexusAuth();
  const { activeOrg, activeWorkspace, can } = useTenant();
  const queryClient = useQueryClient();

  const [selections, setSelections] = useState<Record<string, string>>({});
  const [execution, setExecution] = useState<WorkflowExecutionDto | null>(
    initialExecution ?? workflow.executions?.[0] ?? null,
  );
  const [actionError, setActionError] = useState<string | null>(null);
  const [idempotencyKey] = useState(() =>
    typeof crypto !== 'undefined' && crypto.randomUUID
      ? crypto.randomUUID()
      : `exec-${Date.now()}`,
  );

  const tenantOpts = {
    organizationId: activeOrg?.id,
    workspaceId: activeWorkspace?.id,
  };

  const invalidateAll = async () => {
    await queryClient.invalidateQueries({ queryKey: ['workflows'] });
    await queryClient.invalidateQueries({ queryKey: ['executions'] });
    await queryClient.invalidateQueries({ queryKey: ['approvals'] });
    await queryClient.invalidateQueries({ queryKey: ['tasks'] });
    await queryClient.invalidateQueries({ queryKey: ['reports'] });
    await queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
  };

  const clarifyMutation = useMutation({
    mutationFn: async () => {
      const token = await getToken();
      const res = await apiFetch<WorkflowDto>(`/workflows/${workflow.id}/clarify`, {
        method: 'POST',
        token,
        ...tenantOpts,
        body: { selections },
      });
      return res.data;
    },
    onSuccess: async (updated) => {
      setActionError(null);
      onWorkflowUpdated(updated);
      await invalidateAll();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Clarification failed');
    },
  });

  const approvalMutation = useMutation({
    mutationFn: async ({
      approvalId,
      decision,
    }: {
      approvalId: string;
      decision: 'approve' | 'reject';
    }) => {
      const token = await getToken();
      await apiFetch(`/approvals/${approvalId}/${decision}`, {
        method: 'POST',
        token,
        ...tenantOpts,
        body: {},
      });
      const refreshed = await apiFetch<WorkflowDto>(`/workflows/${workflow.id}`, {
        token,
        ...tenantOpts,
      });
      return refreshed.data;
    },
    onSuccess: async (updated) => {
      setActionError(null);
      onWorkflowUpdated(updated);
      await invalidateAll();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Approval action failed');
    },
  });

  const executeMutation = useMutation({
    mutationFn: async () => {
      const token = await getToken();
      const res = await apiFetch<WorkflowExecutionDto>(`/workflows/${workflow.id}/execute`, {
        method: 'POST',
        token,
        ...tenantOpts,
        idempotencyKey,
        body: { idempotencyKey },
      });
      return res.data;
    },
    onSuccess: async (exec) => {
      setActionError(null);
      setExecution(exec);
      const token = await getToken();
      const refreshed = await apiFetch<WorkflowDto>(`/workflows/${workflow.id}`, {
        token,
        ...tenantOpts,
      });
      onWorkflowUpdated(refreshed.data);
      await invalidateAll();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Execution failed');
    },
  });

  const retryMutation = useMutation({
    mutationFn: async (execId: string) => {
      const token = await getToken();
      const res = await apiFetch<WorkflowExecutionDto>(`/executions/${execId}/retry`, {
        method: 'POST',
        token,
        ...tenantOpts,
      });
      return res.data;
    },
    onSuccess: async (exec) => {
      setActionError(null);
      setExecution(exec);
      await invalidateAll();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Retry failed');
    },
  });

  const cancelMutation = useMutation({
    mutationFn: async (execId: string) => {
      const token = await getToken();
      const res = await apiFetch<WorkflowExecutionDto>(`/executions/${execId}/cancel`, {
        method: 'POST',
        token,
        ...tenantOpts,
      });
      return res.data;
    },
    onSuccess: async (exec) => {
      setActionError(null);
      setExecution(exec);
      await invalidateAll();
    },
    onError: (err) => {
      setActionError(err instanceof ApiClientError ? err.message : 'Cancellation failed');
    },
  });

  const pendingApproval = workflow.approvals?.find(
    (a) => a.status === ApprovalStatus.PENDING,
  );
  const questions = workflow.clarificationOptionsJson ?? [];

  return (
    <div className="space-y-5">
      {actionError && <ErrorBanner message={actionError} />}

      <Card className="space-y-4">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <div className="flex items-center gap-2">
              <StatusPill value={workflow.status} />
              <span className="font-mono text-[11px] text-zinc-500">
                hash:{workflow.planHash.slice(0, 12)}
              </span>
            </div>
            <h2 className="mt-2 text-base font-semibold text-zinc-100">
              {workflow.intentSummary}
            </h2>
            <p className="mt-1 font-mono text-xs text-zinc-400">
              &ldquo;{workflow.rawCommand}&rdquo;
            </p>
          </div>

          {workflow.status === WorkflowStatus.READY && (
            <Button
              onClick={() => executeMutation.mutate()}
              disabled={executeMutation.isPending}
            >
              <Play className="h-3.5 w-3.5" />
              {executeMutation.isPending ? 'Executing...' : 'Execute Workflow'}
            </Button>
          )}
        </div>

        {/* Clarification Picker */}
        {workflow.status === WorkflowStatus.CLARIFICATION_REQUIRED && questions.length > 0 && (
          <div className="space-y-4 rounded-md border border-amber-500/30 bg-amber-500/5 p-4">
            <p className="text-sm font-medium text-amber-200">
              Clarification Required: {workflow.clarificationPrompt}
            </p>
            {questions.map((q) => (
              <div key={q.key} className="space-y-2">
                <p className="text-xs font-medium text-zinc-300">{q.prompt}</p>
                <div className="grid gap-2 sm:grid-cols-2">
                  {q.candidates.map((c) => {
                    const selected = selections[q.key] === c.id;
                    return (
                      <button
                        key={c.id}
                        type="button"
                        onClick={() =>
                          setSelections((prev) => ({ ...prev, [q.key]: c.id }))
                        }
                        className={`rounded-md border px-3 py-2 text-left text-xs transition-colors ${
                          selected
                            ? 'border-indigo-500 bg-indigo-500/20 text-zinc-50'
                            : 'border-zinc-700 bg-zinc-900 text-zinc-300 hover:border-zinc-600'
                        }`}
                      >
                        <div className="font-medium">{c.label}</div>
                        {c.subtitle && (
                          <div className="mt-0.5 font-mono text-[11px] text-zinc-400">
                            {c.subtitle}
                          </div>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
            <Button
              onClick={() => clarifyMutation.mutate()}
              disabled={
                clarifyMutation.isPending ||
                questions.some((q) => !selections[q.key])
              }
            >
              {clarifyMutation.isPending ? 'Resolving...' : 'Confirm Selection & Re-Plan'}
            </Button>
          </div>
        )}

        {/* Approval Gate */}
        {workflow.status === WorkflowStatus.AWAITING_APPROVAL && pendingApproval && (
          <div className="flex flex-col justify-between gap-3 rounded-md border border-amber-500/30 bg-amber-500/5 p-4 sm:flex-row sm:items-center">
            <div className="flex items-start gap-2.5">
              <ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-400" />
              <div>
                <p className="text-sm font-medium text-amber-200">
                  Approval Required Before Execution
                </p>
                <p className="text-xs text-zinc-400">
                  High-risk operations are locked to plan hash{' '}
                  <span className="font-mono">{pendingApproval.planHash.slice(0, 12)}</span>.
                </p>
              </div>
            </div>
            {can(Permission.WORKFLOW_APPROVE) ? (
              <div className="flex items-center gap-2">
                <Button
                  size="sm"
                  onClick={() =>
                    approvalMutation.mutate({
                      approvalId: pendingApproval.id,
                      decision: 'approve',
                    })
                  }
                  disabled={approvalMutation.isPending}
                >
                  <CheckCircle2 className="h-3.5 w-3.5" />
                  Approve
                </Button>
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() =>
                    approvalMutation.mutate({
                      approvalId: pendingApproval.id,
                      decision: 'reject',
                    })
                  }
                  disabled={approvalMutation.isPending}
                >
                  <XCircle className="h-3.5 w-3.5" />
                  Reject
                </Button>
              </div>
            ) : (
              <span className="font-mono text-xs text-amber-300">
                Awaiting Manager / Admin approval
              </span>
            )}
          </div>
        )}

        {/* Planned Steps */}
        {workflow.steps.length > 0 && (
          <div className="space-y-2.5">
            <h3 className="font-mono text-xs uppercase tracking-wider text-zinc-400">
              Planned Steps ({workflow.steps.length})
            </h3>
            {workflow.steps.map((step) => (
              <div
                key={step.id}
                className="rounded-md border border-zinc-800 bg-zinc-950/70 p-3.5"
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <span className="font-mono text-xs text-zinc-500">
                      #{step.stepOrder}
                    </span>
                    <span className="font-mono text-xs font-semibold text-indigo-300">
                      {step.actionName}
                    </span>
                    <StatusPill value={step.riskLevel} />
                    {step.requiresApproval && (
                      <span className="font-mono text-[10px] text-amber-400">
                        APPROVAL_REQUIRED
                      </span>
                    )}
                  </div>
                  <span className="font-mono text-[11px] text-zinc-500">
                    perm: {step.requiredPermission}
                  </span>
                </div>
                <p className="mt-1.5 text-xs text-zinc-300">{step.rationale}</p>
                {Object.keys(step.targetIdsJson).length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-2 font-mono text-[11px] text-zinc-400">
                    {Object.entries(step.targetIdsJson).map(([k, v]) => (
                      <span
                        key={k}
                        className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5"
                      >
                        {k}: {v.slice(0, 8)}…
                      </span>
                    ))}
                    {Object.entries(step.targetVersionJson).map(([k, v]) => (
                      <span
                        key={k}
                        className="rounded border border-zinc-800 bg-zinc-900 px-2 py-0.5"
                      >
                        {k} v{v}
                      </span>
                    ))}
                  </div>
                )}
              </div>
            ))}
          </div>
        )}
      </Card>

      {/* Execution & Verification Results */}
      {execution && (
        <Card className="space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="flex items-center gap-2.5">
              <h3 className="text-sm font-semibold text-zinc-100">Execution &amp; Verification</h3>
              <StatusPill value={execution.status} />
              <span className="font-mono text-[11px] text-zinc-500">
                id:{execution.id.slice(0, 8)}
              </span>
            </div>
            <div className="flex items-center gap-2">
              {(execution.status === ExecutionStatus.FAILED ||
                execution.status === ExecutionStatus.PARTIALLY_COMPLETED) &&
                execution.isRetryable && (
                  <Button
                    size="sm"
                    variant="secondary"
                    onClick={() => retryMutation.mutate(execution.id)}
                    disabled={retryMutation.isPending}
                  >
                    <RefreshCw className="h-3.5 w-3.5" />
                    Safe Retry
                  </Button>
                )}
              {(execution.status === ExecutionStatus.RUNNING ||
                execution.status === ExecutionStatus.QUEUED) && (
                <Button
                  size="sm"
                  variant="danger"
                  onClick={() => cancelMutation.mutate(execution.id)}
                  disabled={cancelMutation.isPending}
                >
                  Cancel
                </Button>
              )}
            </div>
          </div>

          {execution.errorSummary && <ErrorBanner message={execution.errorSummary} />}

          <div className="space-y-2.5">
            {execution.actions.map((act) => {
              const taskId = act.outputJson?.taskId as string | undefined;
              const reportId = act.outputJson?.reportId as string | undefined;
              return (
                <div
                  key={act.id}
                  className="rounded-md border border-zinc-800 bg-zinc-950/70 p-3.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-2">
                      <span className="font-mono text-xs text-zinc-500">
                        #{act.stepOrder}
                      </span>
                      <span className="font-mono text-xs font-semibold text-zinc-100">
                        {act.actionName}
                      </span>
                      <StatusPill value={act.status} />
                      <StatusPill value={act.verificationStatus} />
                    </div>
                    <span className="font-mono text-[11px] text-zinc-500">
                      attempts: {act.attemptCount}
                    </span>
                  </div>

                  {act.verificationDetail && (
                    <p className="mt-1.5 text-xs text-zinc-300">{act.verificationDetail}</p>
                  )}

                  {act.errorMessage && (
                    <p className="mt-1.5 font-mono text-xs text-rose-300">
                      [{act.errorCode}] {act.errorMessage}
                    </p>
                  )}

                  <div className="mt-2 flex flex-wrap gap-3 text-xs">
                    {taskId && (
                      <Link
                        href={`/app/tasks/${taskId}`}
                        className="inline-flex items-center gap-1 text-indigo-400 hover:underline"
                      >
                        View Task <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                    {reportId && (
                      <Link
                        href="/app/reports"
                        className="inline-flex items-center gap-1 text-indigo-400 hover:underline"
                      >
                        View Report <ExternalLink className="h-3 w-3" />
                      </Link>
                    )}
                    <Link
                      href="/app/audit"
                      className="inline-flex items-center gap-1 text-zinc-400 hover:text-zinc-200"
                    >
                      Inspect Audit Trail <ExternalLink className="h-3 w-3" />
                    </Link>
                  </div>
                </div>
              );
            })}
          </div>
        </Card>
      )}
    </div>
  );
}
