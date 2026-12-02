'use client';

import { ApprovalStatus } from '@nexus/shared';
import { useQuery } from '@tanstack/react-query';
import { ArrowRight, Terminal } from 'lucide-react';
import Link from 'next/link';
import {
  Card,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
  StatusPill,
} from '../../../components/ui/primitives';
import { apiFetch } from '../../../lib/api';
import { useNexusAuth } from '../../../lib/auth-context';
import { useTenant } from '../../../lib/tenant-context';
import type {
  ApprovalDto,
  ProjectDto,
  TaskDto,
  WorkflowExecutionDto,
} from '../../../lib/types';

export default function DashboardPage() {
  const { getToken } = useNexusAuth();
  const { activeOrg, activeWorkspace } = useTenant();
  const opts = { organizationId: activeOrg?.id, workspaceId: activeWorkspace?.id };

  const overdueQuery = useQuery({
    queryKey: ['dashboard-overdue', activeOrg?.id, activeWorkspace?.id],
    enabled: Boolean(activeOrg && activeWorkspace),
    queryFn: async () => {
      const token = await getToken();
      return apiFetch<TaskDto[]>('/tasks?overdue=true&pageSize=5', { token, ...opts });
    },
  });

  const projectsQuery = useQuery({
    queryKey: ['dashboard-projects', activeOrg?.id, activeWorkspace?.id],
    enabled: Boolean(activeOrg && activeWorkspace),
    queryFn: async () => {
      const token = await getToken();
      return apiFetch<ProjectDto[]>('/projects?pageSize=5', { token, ...opts });
    },
  });

  const approvalsQuery = useQuery({
    queryKey: ['dashboard-approvals', activeOrg?.id, activeWorkspace?.id],
    enabled: Boolean(activeOrg && activeWorkspace),
    queryFn: async () => {
      const token = await getToken();
      return apiFetch<ApprovalDto[]>(`/approvals?status=${ApprovalStatus.PENDING}`, {
        token,
        ...opts,
      });
    },
  });

  const executionsQuery = useQuery({
    queryKey: ['dashboard-executions', activeOrg?.id, activeWorkspace?.id],
    enabled: Boolean(activeOrg && activeWorkspace),
    queryFn: async () => {
      const token = await getToken();
      return apiFetch<WorkflowExecutionDto[]>('/executions?pageSize=5', { token, ...opts });
    },
  });

  const isLoading =
    overdueQuery.isLoading ||
    projectsQuery.isLoading ||
    approvalsQuery.isLoading ||
    executionsQuery.isLoading;

  const hasError =
    overdueQuery.error || projectsQuery.error || approvalsQuery.error || executionsQuery.error;

  return (
    <div className="space-y-6">
      <PageHeader
        title="Operational Dashboard"
        description="Live workspace metrics backed directly by PostgreSQL."
        actions={
          <Link
            href="/app/command"
            className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-2 text-xs font-medium text-white hover:bg-indigo-500"
          >
            <Terminal className="h-3.5 w-3.5" />
            Open Command Center
          </Link>
        }
      />

      {hasError && (
        <ErrorBanner
          message="Failed to load some dashboard metrics"
          onRetry={() => {
            void overdueQuery.refetch();
            void projectsQuery.refetch();
            void approvalsQuery.refetch();
            void executionsQuery.refetch();
          }}
        />
      )}

      {isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : (
        <>
          <div className="grid gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <Card>
              <p className="font-mono text-xs text-zinc-400">Overdue Tasks</p>
              <p className="mt-2 text-2xl font-semibold text-zinc-50">
                {overdueQuery.data?.meta?.total ?? 0}
              </p>
            </Card>
            <Card>
              <p className="font-mono text-xs text-zinc-400">Active Projects</p>
              <p className="mt-2 text-2xl font-semibold text-zinc-50">
                {projectsQuery.data?.meta?.total ?? 0}
              </p>
            </Card>
            <Card>
              <p className="font-mono text-xs text-zinc-400">Pending Approvals</p>
              <p className="mt-2 text-2xl font-semibold text-amber-300">
                {(approvalsQuery.data?.data ?? []).length}
              </p>
            </Card>
            <Card>
              <p className="font-mono text-xs text-zinc-400">Total Executions</p>
              <p className="mt-2 text-2xl font-semibold text-zinc-50">
                {executionsQuery.data?.meta?.total ?? 0}
              </p>
            </Card>
          </div>

          <div className="grid gap-6 lg:grid-cols-2">
            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-100">Overdue Tasks</h2>
                <Link
                  href="/app/tasks"
                  className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:underline"
                >
                  All tasks <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
              {(overdueQuery.data?.data ?? []).length === 0 ? (
                <EmptyState
                  title="No overdue tasks"
                  description="All open tasks in this workspace are within their due dates."
                />
              ) : (
                <div className="space-y-2">
                  {(overdueQuery.data?.data ?? []).map((t) => (
                    <Link
                      key={t.id}
                      href={`/app/tasks/${t.id}`}
                      className="flex items-center justify-between rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2 hover:border-zinc-700"
                    >
                      <span className="truncate text-xs font-medium text-zinc-200">{t.title}</span>
                      <StatusPill value={t.priority} />
                    </Link>
                  ))}
                </div>
              )}
            </Card>

            <Card className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-sm font-semibold text-zinc-100">Recent Executions</h2>
                <Link
                  href="/app/executions"
                  className="inline-flex items-center gap-1 text-xs text-indigo-400 hover:underline"
                >
                  All executions <ArrowRight className="h-3 w-3" />
                </Link>
              </div>
              {(executionsQuery.data?.data ?? []).length === 0 ? (
                <EmptyState
                  title="No executions yet"
                  description="Run a workflow from the Command Center to see verified execution results."
                />
              ) : (
                <div className="space-y-2">
                  {(executionsQuery.data?.data ?? []).map((ex) => (
                    <Link
                      key={ex.id}
                      href={`/app/workflows/${ex.workflowId}`}
                      className="flex items-center justify-between rounded-md border border-zinc-800 bg-zinc-950/60 px-3 py-2 hover:border-zinc-700"
                    >
                      <span className="truncate text-xs font-medium text-zinc-200">
                        {ex.workflow?.intentSummary ?? ex.id.slice(0, 8)}
                      </span>
                      <StatusPill value={ex.status} />
                    </Link>
                  ))}
                </div>
              )}
            </Card>
          </div>
        </>
      )}
    </div>
  );
}
