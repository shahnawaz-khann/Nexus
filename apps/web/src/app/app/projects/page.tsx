'use client';

import { Permission, ProjectStatus } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Plus, Trash2 } from 'lucide-react';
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
import type { ProjectDto } from '../../../lib/types';

export default function ProjectsPage() {
  const { getToken } = useNexusAuth();
  const { activeOrg, activeWorkspace, can } = useTenant();
  const queryClient = useQueryClient();

  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [status, setStatus] = useState<ProjectStatus>(ProjectStatus.ACTIVE);
  const [search, setSearch] = useState('');
  const [error, setError] = useState<string | null>(null);

  const opts = { organizationId: activeOrg?.id, workspaceId: activeWorkspace?.id };

  const projectsQuery = useQuery({
    queryKey: ['projects', activeOrg?.id, activeWorkspace?.id, search],
    enabled: Boolean(activeOrg && activeWorkspace),
    queryFn: async () => {
      const token = await getToken();
      const qs = search.trim() ? `&search=${encodeURIComponent(search.trim())}` : '';
      const res = await apiFetch<ProjectDto[]>(`/projects?page=1&pageSize=50${qs}`, {
        token,
        ...opts,
      });
      return res.data;
    },
  });

  const createMutation = useMutation({
    mutationFn: async () => {
      const token = await getToken();
      return apiFetch<ProjectDto>('/projects', {
        method: 'POST',
        token,
        ...opts,
        body: {
          name: name.trim(),
          ...(description.trim() ? { description: description.trim() } : {}),
          status,
        },
      });
    },
    onSuccess: async () => {
      setName('');
      setDescription('');
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create project');
    },
  });

  const archiveMutation = useMutation({
    mutationFn: async (projectId: string) => {
      const token = await getToken();
      return apiFetch(`/projects/${projectId}`, {
        method: 'DELETE',
        token,
        ...opts,
      });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['projects'] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Failed to archive project');
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Projects"
        description="Manage workspace projects and monitor delivery status."
      />

      {error && <ErrorBanner message={error} />}

      {can(Permission.PROJECT_CREATE) && (
        <Card>
          <h2 className="text-sm font-semibold text-zinc-100">Create Project</h2>
          <form
            className="mt-3 grid gap-3 sm:grid-cols-4"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              createMutation.mutate();
            }}
          >
            <input
              value={name}
              onChange={(e) => setName(e.target.value)}
              placeholder="Project name"
              className="rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
              required
            />
            <input
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Description (optional)"
              className="rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
            />
            <select
              value={status}
              onChange={(e) => setStatus(e.target.value as ProjectStatus)}
              className="rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
            >
              <option value={ProjectStatus.PLANNED}>PLANNED</option>
              <option value={ProjectStatus.ACTIVE}>ACTIVE</option>
              <option value={ProjectStatus.AT_RISK}>AT_RISK</option>
              <option value={ProjectStatus.COMPLETED}>COMPLETED</option>
            </select>
            <Button type="submit" disabled={createMutation.isPending}>
              <Plus className="h-4 w-4" />
              {createMutation.isPending ? 'Creating...' : 'Create Project'}
            </Button>
          </form>
        </Card>
      )}

      <div className="flex items-center gap-3">
        <input
          value={search}
          onChange={(e) => setSearch(e.target.value)}
          placeholder="Search projects..."
          className="w-full max-w-xs rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
        />
      </div>

      {projectsQuery.isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : projectsQuery.error ? (
        <ErrorBanner
          message="Failed to load projects"
          onRetry={() => void projectsQuery.refetch()}
        />
      ) : (projectsQuery.data ?? []).length === 0 ? (
        <EmptyState
          title="No projects found"
          description="Create a project above to start tracking tasks and workflows."
        />
      ) : (
        <div className="grid gap-4 md:grid-cols-2">
          {(projectsQuery.data ?? []).map((proj) => (
            <Card key={proj.id} className="flex flex-col justify-between space-y-3">
              <div>
                <div className="flex items-center justify-between gap-2">
                  <h3 className="text-sm font-semibold text-zinc-100">{proj.name}</h3>
                  <StatusPill value={proj.status} />
                </div>
                {proj.description && (
                  <p className="mt-1.5 text-xs text-zinc-400">{proj.description}</p>
                )}
              </div>
              <div className="flex items-center justify-between border-t border-zinc-800 pt-3 text-xs text-zinc-500">
                <span className="font-mono">
                  v{proj.version} • {proj._count?.tasks ?? 0} tasks
                </span>
                {can(Permission.PROJECT_DELETE) && (
                  <button
                    type="button"
                    onClick={() => archiveMutation.mutate(proj.id)}
                    className="inline-flex items-center gap-1 text-rose-400 hover:text-rose-300"
                  >
                    <Trash2 className="h-3.5 w-3.5" /> Archive
                  </button>
                )}
              </div>
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
