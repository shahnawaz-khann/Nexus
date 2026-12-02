'use client';

import { Permission, TaskStatus } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import Link from 'next/link';
import { useParams } from 'next/navigation';
import React, { useState } from 'react';
import {
  Button,
  Card,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
  StatusPill,
} from '../../../../components/ui/primitives';
import { apiFetch, ApiClientError } from '../../../../lib/api';
import { useNexusAuth } from '../../../../lib/auth-context';
import { useTenant } from '../../../../lib/tenant-context';
import type { MemberDto, TaskDto } from '../../../../lib/types';

export default function TaskDetailPage() {
  const params = useParams<{ id: string }>();
  const { getToken } = useNexusAuth();
  const { activeOrg, activeWorkspace, can } = useTenant();
  const queryClient = useQueryClient();

  const [commentBody, setCommentBody] = useState('');
  const [error, setError] = useState<string | null>(null);
  const opts = { organizationId: activeOrg?.id, workspaceId: activeWorkspace?.id };

  const taskQuery = useQuery({
    queryKey: ['task', params.id, activeOrg?.id, activeWorkspace?.id],
    enabled: Boolean(params.id && activeOrg && activeWorkspace),
    queryFn: async () => {
      const token = await getToken();
      const res = await apiFetch<TaskDto>(`/tasks/${params.id}`, { token, ...opts });
      return res.data;
    },
  });

  const membersQuery = useQuery({
    queryKey: ['members', activeOrg?.id],
    enabled: Boolean(activeOrg && activeWorkspace),
    queryFn: async () => {
      const token = await getToken();
      const res = await apiFetch<MemberDto[]>('/members', { token, ...opts });
      return res.data;
    },
  });

  const updateMutation = useMutation({
    mutationFn: async (patch: { status?: TaskStatus; assigneeId?: string | null }) => {
      const token = await getToken();
      return apiFetch<TaskDto>(`/tasks/${params.id}`, {
        method: 'PATCH',
        token,
        ...opts,
        body: {
          ...patch,
          expectedVersion: taskQuery.data?.version ?? 1,
        },
      });
    },
    onSuccess: async () => {
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['task', params.id] });
      await queryClient.invalidateQueries({ queryKey: ['tasks'] });
    },
    onError: (err) => {
      setError(
        err instanceof ApiClientError
          ? `${err.code}: ${err.message}`
          : 'Failed to update task',
      );
    },
  });

  const commentMutation = useMutation({
    mutationFn: async () => {
      const token = await getToken();
      return apiFetch(`/tasks/${params.id}/comments`, {
        method: 'POST',
        token,
        ...opts,
        body: { body: commentBody.trim() },
      });
    },
    onSuccess: async () => {
      setCommentBody('');
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['task', params.id] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Failed to post comment');
    },
  });

  const task = taskQuery.data;

  return (
    <div className="space-y-6">
      <PageHeader
        title={task?.title ?? 'Task Detail'}
        description="Inspect task state, optimistic concurrency version, and comments."
        actions={
          <Link
            href="/app/tasks"
            className="inline-flex items-center gap-1.5 rounded-md border border-zinc-700 bg-zinc-900 px-3 py-1.5 text-xs text-zinc-200 hover:bg-zinc-800"
          >
            <ArrowLeft className="h-3.5 w-3.5" />
            All Tasks
          </Link>
        }
      />

      {error && <ErrorBanner message={error} onRetry={() => void taskQuery.refetch()} />}

      {taskQuery.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : taskQuery.error ? (
        <ErrorBanner
          message={
            taskQuery.error instanceof ApiClientError
              ? taskQuery.error.message
              : 'Failed to load task'
          }
          onRetry={() => void taskQuery.refetch()}
        />
      ) : task ? (
        <div className="grid gap-6 lg:grid-cols-3">
          <Card className="space-y-4 lg:col-span-2">
            <div className="flex flex-wrap items-center gap-2">
              <StatusPill value={task.status} />
              <StatusPill value={task.priority} />
              <span className="font-mono text-xs text-zinc-500">v{task.version}</span>
            </div>

            <p className="text-sm text-zinc-300">
              {task.description || 'No description provided.'}
            </p>

            <div className="grid gap-4 border-t border-zinc-800 pt-4 sm:grid-cols-2">
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Status</label>
                <select
                  value={task.status}
                  disabled={!can(Permission.TASK_UPDATE) || updateMutation.isPending}
                  onChange={(e) =>
                    updateMutation.mutate({ status: e.target.value as TaskStatus })
                  }
                  className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
                >
                  {Object.values(TaskStatus).map((s) => (
                    <option key={s} value={s}>
                      {s}
                    </option>
                  ))}
                </select>
              </div>
              <div>
                <label className="mb-1 block text-xs text-zinc-400">Assignee</label>
                <select
                  value={task.assigneeId ?? ''}
                  disabled={!can(Permission.TASK_ASSIGN) || updateMutation.isPending}
                  onChange={(e) =>
                    updateMutation.mutate({
                      assigneeId: e.target.value ? e.target.value : null,
                    })
                  }
                  className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
                >
                  <option value="">Unassigned</option>
                  {(membersQuery.data ?? []).map((m) => (
                    <option key={m.user.id} value={m.user.id}>
                      {m.user.name} ({m.role})
                    </option>
                  ))}
                </select>
              </div>
            </div>
          </Card>

          <Card className="space-y-4">
            <h2 className="text-sm font-semibold text-zinc-100">Comments</h2>
            <div className="space-y-2.5">
              {(task.comments ?? []).length === 0 ? (
                <p className="text-xs text-zinc-500">No comments yet.</p>
              ) : (
                (task.comments ?? []).map((c) => (
                  <div
                    key={c.id}
                    className="rounded border border-zinc-800 bg-zinc-950/70 p-2.5 text-xs"
                  >
                    <div className="flex items-center justify-between text-[11px] text-zinc-400">
                      <span className="font-medium text-zinc-200">{c.author.name}</span>
                      <span>{new Date(c.createdAt).toLocaleString()}</span>
                    </div>
                    <p className="mt-1 text-zinc-300">{c.body}</p>
                  </div>
                ))
              )}
            </div>

            {can(Permission.TASK_UPDATE) && (
              <form
                className="space-y-2 border-t border-zinc-800 pt-3"
                onSubmit={(e) => {
                  e.preventDefault();
                  if (!commentBody.trim()) return;
                  commentMutation.mutate();
                }}
              >
                <textarea
                  value={commentBody}
                  onChange={(e) => setCommentBody(e.target.value)}
                  placeholder="Add a comment..."
                  rows={2}
                  className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-xs text-zinc-100"
                  required
                />
                <Button size="sm" type="submit" disabled={commentMutation.isPending}>
                  Post Comment
                </Button>
              </form>
            )}
          </Card>
        </div>
      ) : null}
    </div>
  );
}
