'use client';

import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import { useState } from 'react';
import { ErrorBanner, LoadingSkeleton, PageHeader } from '../../../../components/ui/primitives';
import { WorkflowInspector } from '../../../../components/workflow/WorkflowInspector';
import { apiFetch, ApiClientError } from '../../../../lib/api';
import { useNexusAuth } from '../../../../lib/auth-context';
import { useTenant } from '../../../../lib/tenant-context';
import type { WorkflowDto } from '../../../../lib/types';

export default function WorkflowDetailPage() {
  const params = useParams<{ id: string }>();
  const { getToken } = useNexusAuth();
  const { activeOrg, activeWorkspace } = useTenant();
  const [overrideWf, setOverrideWf] = useState<WorkflowDto | null>(null);

  const query = useQuery({
    queryKey: ['workflow', params.id, activeOrg?.id, activeWorkspace?.id],
    enabled: Boolean(params.id && activeOrg && activeWorkspace),
    queryFn: async () => {
      const token = await getToken();
      const res = await apiFetch<WorkflowDto>(`/workflows/${params.id}`, {
        token,
        organizationId: activeOrg?.id,
        workspaceId: activeWorkspace?.id,
      });
      return res.data;
    },
  });

  const wf = overrideWf ?? query.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Workflow Inspector"
        description="Inspect resolved targets, plan hash, approvals, and execution verification."
        actions={
          <Link
            href="/app/command"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            Back to Command Center
          </Link>
        }
      />

      {query.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : query.error ? (
        <ErrorBanner
          message={
            query.error instanceof ApiClientError
              ? query.error.message
              : 'Failed to load workflow'
          }
          onRetry={() => void query.refetch()}
        />
      ) : wf ? (
        <WorkflowInspector workflow={wf} onWorkflowUpdated={(u) => setOverrideWf(u)} />
      ) : null}
    </div>
  );
}
