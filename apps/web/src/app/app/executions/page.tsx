'use client';

import { ExecutionStatus } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useState } from 'react';
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
  StatusPill,
} from '../../../components/ui/primitives';
import { apiFetch, ApiClientError } from '../../../lib/api';
import { useNexusAuth } from '../../../lib/auth-context';
import { useTenant } from '../../../lib/tenant-context';
import type { WorkflowExecutionDto } from '../../../lib/types';

export default function ExecutionsPage() {
  const { getToken } = useNexusAuth();
  const { activeOrg, activeWorkspace } = useTenant();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const opts = { organizationId: activeOrg?.id, workspaceId: activeWorkspace?.id };

  const executionsQuery = useQuery({
    queryKey: ['executions', activeOrg?.id, activeWorkspace?.id],
    enabled: Boolean(activeOrg && activeWorkspace),
    queryFn: async () => {
      const token = await getToken();
      const res = await apiFetch<WorkflowExecutionDto[]>('/executions?page=1&pageSize=30', {
        token,
        ...opts,
      });
      return res.data;
    },
  });

  const retryMutation = useMutation({
    mutationFn: async (id: string) => {
      const token = await getToken();
      return apiFetch(`/executions/${id}/retry`, { method: 'POST', token, ...opts });
    },
    onSuccess: async () => {
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['executions'] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Retry failed');
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Execution History"
        description="Traceable history of workflow runs, verification outcomes, and safe retries."
      />

      {error && <ErrorBanner message={error} />}

      {executionsQuery.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : executionsQuery.error ? (
        <ErrorBanner
          message="Failed to load executions"
          onRetry={() => void executionsQuery.refetch()}
        />
      ) : (executionsQuery.data ?? []).length === 0 ? (
        <EmptyState
          title="No executions recorded"
          description="Execute a workflow from the Command Center to inspect its step-by-step run."
        />
      ) : (
        <div className="space-y-3">
          {(executionsQuery.data ?? []).map((ex) => (
            <Card key={ex.id} className="space-y-3">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  <StatusPill value={ex.status} />
                  <span className="text-sm font-medium text-zinc-100">
                    {ex.workflow?.intentSummary ?? ex.id.slice(0, 8)}
                  </span>
                </div>
                <div className="flex items-center gap-2">
                  {(ex.status === ExecutionStatus.FAILED ||
                    ex.status === ExecutionStatus.PARTIALLY_COMPLETED) &&
                    ex.isRetryable && (
                      <Button
                        size="sm"
                        variant="secondary"
                        onClick={() => retryMutation.mutate(ex.id)}
                        disabled={retryMutation.isPending}
                      >
                        <RefreshCw className="h-3.5 w-3.5" /> Retry
                      </Button>
                    )}
                  <Link
                    href={`/app/workflows/${ex.workflowId}`}
                    className="rounded border border-zinc-700 px-2.5 py-1 text-xs text-zinc-300 hover:bg-zinc-800"
                  >
                    Inspect
                  </Link>
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                {ex.actions.map((a) => (
                  <div
                    key={a.id}
                    className="flex items-center gap-1.5 rounded border border-zinc-800 bg-zinc-950 px-2 py-1 font-mono text-[11px]"
                  >
                    <span className="text-zinc-400">#{a.stepOrder} {a.actionName}</span>
                    <StatusPill value={a.status} />
                    <StatusPill value={a.verificationStatus} />
                  </div>
                ))}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
