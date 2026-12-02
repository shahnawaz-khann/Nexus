'use client';

import { Permission, TaskPriority, TaskStatus } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus } from 'lucide-react';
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
import { apiFetch, ApiClientError } from '../../../lib/api';
import { useNexusAuth } from '../../../lib/auth-context';
import { useTenant } from '../../../lib/tenant-context';
import type { ProjectDto, TaskDto } from '../../../lib/types';

export default function TasksPage() {
  const { getToken } = useNexusAuth();
  const { activeOrg, activeWorkspace, can } = useTenant();
  const queryClient = useQueryClient();

  const [projectId, setProjectId] = useState('');
  const [title, setTitle] = useState('');
  const [priority, setPriority] = useState<TaskPriority>(TaskPriority.MEDIUM);
  const [dueDate, setDueDate] = useState('');
  const [overdueOnly, setOverdueOnly] = useState(false);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const opts = { organizationId: activeOrg?.id, workspaceId: activeWorkspace?.id };

  const projectsQuery = useQuery({
    queryKey: ['projects-dropdown', activeOrg?.id, activeWorkspace?.id],
    enabled: Boolean(activeOrg && activeWorkspace),
    queryFn: async () => {
      const token = await getToken();
      const res = await apiFetch<ProjectDto[]>('/projects?pageSize=50', { token, ...opts });
      return res.data;
    },
  });

  const tasksQuery = useQuery({
    queryKey: ['tasks', activeOrg?.id, activeWorkspace?.id, overdueOnly, search],
    enabled: Boolean(activeOrg && activeWorkspace),
    queryFn: async () => {
      const token = await getToken();
      const params = new URLSearchParams({ page: '1', pageSize: '50' });
      if (overdueOnly) params.set('overdue', 'true');
      if (search.trim()) params.set('search', search.trim());
      const res = await apiFetch<TaskDto[]>(`/tasks?${params.toString()}`, { token, ...opts });
      return res.data;
    },
  });

  const projects = projectsQuery.data ?? [];
  const effectiveProjectId = projectId || projects[0]?.id || '';

  const createMutation = useMutation({
    mutationFn: async () => {
      const token = await getToken();
      return apiFetch<TaskDto>('/tasks', {
        method: 'POST',
        token,
        ...opts,
        body: {
          projectId: effectiveProjectId,
          title: title.trim(),
          priority,
          status: TaskStatus.TODO,
          ...(dueDate ? { dueDate: new Date(dueDate).toISOString() } : {}),
        },
      });
    },
    onSuccess: async () => {
      setTitle('');
      setDueDate('');
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create task');
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Tasks"
        description="Track, filter, and inspect workspace tasks with optimistic concurrency."
      />

      {error && <ErrorBanner message={error} />}

      {can(Permission.TASK_CREATE) && projects.length > 0 && (
        <Card>
          <h2 className="text-sm font-semibold text-zinc-100">Create Task</h2>
          <form
            className="mt-3 grid gap-3 sm:grid-cols-5"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              createMutation.mutate();
            }}
          >
            <select
              value={effectiveProjectId}
              onChange={(e) => setProjectId(e.target.value)}
              aria-label="Project"
              className="rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
            >
              {projects.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.name}
                </option>
              ))}
            </select>
            <input
              value={title}
              onChange={(e) => setTitle(e.target.value)}
              placeholder="Task title"
              className="rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 sm:col-span-2"
              required
            />
            <select
              value={priority}
              onChange={(e) => setPriority(e.target.value as TaskPriority)}
              aria-label="Priority"
              className="rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
            >
              <option value={TaskPriority.LOW}>LOW</option>
              <option value={TaskPriority.MEDIUM}>MEDIUM</option>
              <option value={TaskPriority.HIGH}>HIGH</option>
              <option value={TaskPriority.URGENT}>URGENT</option>
            </select>
            <Button type="submit" disabled={createMutation.isPending}>
              <Plus className="h-4 w-4" />
              {createMutation.isPending ? 'Adding...' : 'Add Task'}
            </Button>
          </form>
        </Card>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search tasks..."
          className="w-full max-w-xs rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
        />
        <label className="inline-flex items-center gap-2 text-xs text-zinc-300">
          <input
            type="checkbox"
            checked={overdueOnly}
            onChange={(e) => setOverdueOnly(e.target.checked)}
            className="rounded border-zinc-700 bg-zinc-900"
          />
          Overdue only
        </label>
      </div>

      {tasksQuery.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : tasksQuery.error ? (
        <ErrorBanner message="Failed to load tasks" onRetry={() => void tasksQuery.refetch()} />
      ) : (tasksQuery.data ?? []).length === 0 ? (
        <EmptyState
          title="No tasks found"
          description="Create a task or adjust your filters."
        />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800 bg-zinc-900/70 font-mono text-zinc-400">
              <tr>
                <th className="px-4 py-3">Title</th>
                <th className="px-4 py-3">Project</th>
                <th className="px-4 py-3">Priority</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Assignee</th>
                <th className="px-4 py-3">Version</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800/80 bg-zinc-950/60">
              {(tasksQuery.data ?? []).map((t) => (
                <tr key={t.id} className="hover:bg-zinc-900/40">
                  <td className="px-4 py-3 font-medium text-zinc-100">
                    <Link href={`/app/tasks/${t.id}`} className="hover:text-indigo-400 hover:underline">
                      {t.title}
                    </Link>
                  </td>
                  <td className="px-4 py-3 text-zinc-400">{t.project?.name ?? '—'}</td>
                  <td className="px-4 py-3">
                    <StatusPill value={t.priority} />
                  </td>
                  <td className="px-4 py-3">
                    <StatusPill value={t.status} />
                  </td>
                  <td className="px-4 py-3 text-zinc-300">
                    {t.assignee?.name ?? 'Unassigned'}
                  </td>
                  <td className="px-4 py-3 font-mono text-zinc-500">v{t.version}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
