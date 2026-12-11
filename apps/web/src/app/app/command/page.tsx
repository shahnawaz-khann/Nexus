'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Sparkles, Terminal } from 'lucide-react';
import Link from 'next/link';
import React, { useState } from 'react';
import {
  Button,
  Card,
  EmptyState,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
  StatusPill,
} from '../../../components/ui/primitives';
import { WorkflowInspector } from '../../../components/workflow/WorkflowInspector';
import { apiFetch, ApiClientError } from '../../../lib/api';
import { useNexusAuth } from '../../../lib/auth-context';
import { useTenant } from '../../../lib/tenant-context';
import type { ActionCapabilityDto, WorkflowDto } from '../../../lib/types';

const EXAMPLE_PROMPTS = [
  'Find all overdue high-priority tasks, identify the oldest one, assign it to me, and generate a report of the remaining overdue tasks.',
  'Generate a report of all projects and their status.',
  'Complete the oldest pending task.',
  'Assign the task to Bob',
];

export default function CommandCenterPage() {
  const { getToken } = useNexusAuth();
  const { activeOrg, activeWorkspace } = useTenant();
  const queryClient = useQueryClient();

  const [command, setCommand] = useState('');
  const [activeWorkflow, setActiveWorkflow] = useState<WorkflowDto | null>(null);
  const [interpretError, setInterpretError] = useState<string | null>(null);

  const capabilitiesQuery = useQuery({
    queryKey: ['intent-capabilities', activeOrg?.id, activeWorkspace?.id],
    enabled: Boolean(activeOrg && activeWorkspace),
    staleTime: 5 * 60_000,
    queryFn: async () => {
      const token = await getToken();
      const res = await apiFetch<ActionCapabilityDto[]>('/intent/capabilities', {
        token,
        organizationId: activeOrg?.id,
        workspaceId: activeWorkspace?.id,
      });
      return res.data;
    },
  });

  const historyQuery = useQuery({
    queryKey: ['workflows', activeOrg?.id, activeWorkspace?.id],
    enabled: Boolean(activeOrg && activeWorkspace),
    queryFn: async () => {
      const token = await getToken();
      const res = await apiFetch<WorkflowDto[]>('/workflows?page=1&pageSize=10', {
        token,
        organizationId: activeOrg?.id,
        workspaceId: activeWorkspace?.id,
      });
      return res.data;
    },
  });

  const interpretMutation = useMutation({
    mutationFn: async (rawCommand: string) => {
      const token = await getToken();
      const res = await apiFetch<{
        workflow: WorkflowDto;
        meta: { provider: string; latencyMs: number };
      }>('/intent/interpret', {
        method: 'POST',
        token,
        organizationId: activeOrg?.id,
        workspaceId: activeWorkspace?.id,
        body: { command: rawCommand },
      });
      return res.data;
    },
    onSuccess: async (data) => {
      setInterpretError(null);
      setActiveWorkflow(data.workflow);
      await queryClient.invalidateQueries({ queryKey: ['workflows'] });
      await queryClient.invalidateQueries({ queryKey: ['approvals'] });
      await queryClient.invalidateQueries({ queryKey: ['audit-logs'] });
    },
    onError: (err) => {
      setInterpretError(
        err instanceof ApiClientError ? `${err.code}: ${err.message}` : 'Failed to interpret command',
      );
    },
  });

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!command.trim()) return;
    setInterpretError(null);
    interpretMutation.mutate(command.trim());
  };

  return (
    <div className="space-y-6">
      <PageHeader
        title="Command Center"
        description="Express an operational objective. NEXUS resolves real entities, enforces RBAC & approvals, executes atomically, and verifies database state."
      />

      <Card className="space-y-4">
        <form onSubmit={handleSubmit} className="space-y-3">
          <label htmlFor="nexus-command-input" className="block text-xs font-medium text-zinc-300">
            Operational Command
          </label>
          <div className="flex flex-col gap-2 sm:flex-row">
            <input
              id="nexus-command-input"
              value={command}
              onChange={(e) => setCommand(e.target.value)}
              placeholder="e.g. Find all overdue high-priority tasks, identify the oldest one, assign it to me..."
              className="flex-1 rounded-md border border-zinc-700 bg-zinc-950 px-3.5 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-500 focus:border-indigo-500 focus:outline-none"
              minLength={3}
              maxLength={1000}
              required
            />
            <Button type="submit" disabled={interpretMutation.isPending || !command.trim()}>
              <Terminal className="h-4 w-4" />
              {interpretMutation.isPending ? 'Planning...' : 'Interpret & Plan'}
            </Button>
          </div>
        </form>

        <div className="flex flex-wrap items-center gap-2">
          <span className="inline-flex items-center gap-1 text-[11px] text-zinc-500">
            <Sparkles className="h-3 w-3" /> Examples:
          </span>
          {EXAMPLE_PROMPTS.map((prompt) => (
            <button
              key={prompt}
              type="button"
              onClick={() => setCommand(prompt)}
              className="rounded border border-zinc-800 bg-zinc-950 px-2.5 py-1 text-left text-[11px] text-zinc-300 hover:border-zinc-700 hover:text-zinc-100"
            >
              {prompt.length > 64 ? `${prompt.slice(0, 64)}…` : prompt}
            </button>
          ))}
        </div>
      </Card>

      {interpretError && <ErrorBanner message={interpretError} />}

      {activeWorkflow && (
        <WorkflowInspector
          key={activeWorkflow.id}
          workflow={activeWorkflow}
          onWorkflowUpdated={(wf) => setActiveWorkflow(wf)}
        />
      )}

      <div className="grid gap-6 lg:grid-cols-3">
        <div className="lg:col-span-2">
          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-zinc-100">Recent Workflows</h2>
            {historyQuery.isLoading ? (
              <LoadingSkeleton rows={3} />
            ) : historyQuery.error ? (
              <ErrorBanner
                message="Failed to load workflow history"
                onRetry={() => void historyQuery.refetch()}
              />
            ) : (historyQuery.data ?? []).length === 0 ? (
              <EmptyState
                title="No workflows planned yet"
                description="Enter a command above to generate your first verifiable workflow."
              />
            ) : (
              <div className="space-y-2">
                {(historyQuery.data ?? []).map((wf) => (
                  <div
                    key={wf.id}
                    className="flex flex-wrap items-center justify-between gap-2 rounded-md border border-zinc-800 bg-zinc-950/60 px-3.5 py-2.5"
                  >
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-xs font-medium text-zinc-100">
                        {wf.intentSummary}
                      </p>
                      <p className="truncate font-mono text-[11px] text-zinc-500">
                        {wf.rawCommand}
                      </p>
                    </div>
                    <div className="flex items-center gap-2">
                      <StatusPill value={wf.status} />
                      <button
                        type="button"
                        onClick={() => setActiveWorkflow(wf)}
                        className="rounded border border-zinc-700 px-2 py-1 text-[11px] text-zinc-300 hover:bg-zinc-800"
                      >
                        Load
                      </button>
                      <Link
                        href={`/app/workflows/${wf.id}`}
                        className="text-[11px] text-indigo-400 hover:underline"
                      >
                        Inspect
                      </Link>
                    </div>
                  </div>
                ))}
              </div>
            )}
          </Card>
        </div>

        <Card className="space-y-3">
          <h2 className="text-sm font-semibold text-zinc-100">Allowlisted Capabilities</h2>
          <p className="text-xs text-zinc-400">
            The AI can only plan operations from this server-enforced registry.
          </p>
          {capabilitiesQuery.isLoading ? (
            <LoadingSkeleton rows={3} />
          ) : (
            <div className="space-y-2">
              {(capabilitiesQuery.data ?? []).map((cap) => (
                <div
                  key={cap.name}
                  className="rounded border border-zinc-800 bg-zinc-950/60 p-2.5"
                >
                  <div className="flex items-center justify-between">
                    <span className="font-mono text-xs text-indigo-300">{cap.name}</span>
                    <StatusPill value={cap.riskLevel} />
                  </div>
                  <p className="mt-1 text-[11px] text-zinc-400">{cap.description}</p>
                </div>
              ))}
            </div>
          )}
        </Card>
      </div>
    </div>
  );
}
