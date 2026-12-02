'use client';

import { ApprovalStatus, Permission } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { CheckCircle2, XCircle } from 'lucide-react';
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
import type { ApprovalDto } from '../../../lib/types';

export default function ApprovalsPage() {
  const { getToken } = useNexusAuth();
  const { activeOrg, activeWorkspace, can } = useTenant();
  const queryClient = useQueryClient();
  const [error, setError] = useState<string | null>(null);
  const opts = { organizationId: activeOrg?.id, workspaceId: activeWorkspace?.id };

  const approvalsQuery = useQuery({
    queryKey: ['approvals', activeOrg?.id, activeWorkspace?.id],
    enabled: Boolean(activeOrg && activeWorkspace),
    queryFn: async () => {
      const token = await getToken();
      const res = await apiFetch<ApprovalDto[]>('/approvals', { token, ...opts });
      return res.data;
    },
  });

  const decideMutation = useMutation({
    mutationFn: async ({
      id,
      decision,
    }: {
      id: string;
      decision: 'approve' | 'reject';
    }) => {
      const token = await getToken();
      return apiFetch(`/approvals/${id}/${decision}`, {
        method: 'POST',
        token,
        ...opts,
        body: {},
      });
    },
    onSuccess: async () => {
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['approvals'] });
      await queryClient.invalidateQueries({ queryKey: ['workflows'] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Approval decision failed');
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Approval Center"
        description="Review and authorize high-risk workflows locked to canonical plan hashes."
      />

      {error && <ErrorBanner message={error} />}

      {approvalsQuery.isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : approvalsQuery.error ? (
        <ErrorBanner
          message="Failed to load approvals"
          onRetry={() => void approvalsQuery.refetch()}
        />
      ) : (approvalsQuery.data ?? []).length === 0 ? (
        <EmptyState
          title="No approval requests"
          description="High-risk workflows requiring human authorization will appear here."
        />
      ) : (
        <div className="space-y-3">
          {(approvalsQuery.data ?? []).map((a) => (
            <Card key={a.id} className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
              <div className="space-y-1">
                <div className="flex flex-wrap items-center gap-2">
                  <StatusPill value={a.status} />
                  <span className="font-mono text-[11px] text-zinc-500">
                    hash:{a.planHash.slice(0, 12)}
                  </span>
                </div>
                <p className="text-sm font-medium text-zinc-100">
                  {a.workflow?.intentSummary ?? 'Workflow Approval'}
                </p>
                <p className="text-xs text-zinc-400">
                  Requested by {a.requestedBy?.name ?? a.requestedById} •{' '}
                  {new Date(a.createdAt).toLocaleString()}
                </p>
                {a.decidedBy && (
                  <p className="text-xs text-zinc-500">
                    Decided by {a.decidedBy.name} on{' '}
                    {a.decidedAt ? new Date(a.decidedAt).toLocaleString() : '—'}
                  </p>
                )}
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <Link
                  href={`/app/workflows/${a.workflowId}`}
                  className="rounded border border-zinc-700 px-2.5 py-1.5 text-xs text-zinc-300 hover:bg-zinc-800"
                >
                  Inspect Plan
                </Link>
                {a.status === ApprovalStatus.PENDING && can(Permission.WORKFLOW_APPROVE) && (
                  <>
                    <Button
                      size="sm"
                      onClick={() => decideMutation.mutate({ id: a.id, decision: 'approve' })}
                      disabled={decideMutation.isPending}
                    >
                      <CheckCircle2 className="h-3.5 w-3.5" /> Approve
                    </Button>
                    <Button
                      size="sm"
                      variant="danger"
                      onClick={() => decideMutation.mutate({ id: a.id, decision: 'reject' })}
                      disabled={decideMutation.isPending}
                    >
                      <XCircle className="h-3.5 w-3.5" /> Reject
                    </Button>
                  </>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
