'use client';

import { Permission } from '@nexus/shared';
import { useMutation } from '@tanstack/react-query';
import React, { useState } from 'react';
import { Button, Card, ErrorBanner, PageHeader } from '../../../components/ui/primitives';
import { apiFetch, ApiClientError } from '../../../lib/api';
import { useNexusAuth } from '../../../lib/auth-context';
import { useTenant } from '../../../lib/tenant-context';

export default function SettingsPage() {
  const { getToken } = useNexusAuth();
  const { activeOrg, activeWorkspace, can, refreshOrganizations } = useTenant();

  const [orgName, setOrgName] = useState(activeOrg?.name ?? '');
  const [wsName, setWsName] = useState('');
  const [wsSlug, setWsSlug] = useState('');
  const [message, setMessage] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const opts = { organizationId: activeOrg?.id, workspaceId: activeWorkspace?.id };

  const updateOrgMutation = useMutation({
    mutationFn: async () => {
      const token = await getToken();
      return apiFetch('/org', {
        method: 'PATCH',
        token,
        ...opts,
        body: { name: orgName.trim() },
      });
    },
    onSuccess: async () => {
      setError(null);
      setMessage('Organization updated.');
      await refreshOrganizations();
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Update failed');
    },
  });

  const createWsMutation = useMutation({
    mutationFn: async () => {
      const token = await getToken();
      return apiFetch('/workspaces', {
        method: 'POST',
        token,
        ...opts,
        body: { name: wsName.trim(), slug: wsSlug.trim().toLowerCase() },
      });
    },
    onSuccess: async () => {
      setWsName('');
      setWsSlug('');
      setError(null);
      setMessage('Workspace created.');
      await refreshOrganizations();
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Workspace creation failed');
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Organization & Workspace Settings"
        description="Manage tenant configuration and provision additional workspaces."
      />

      {error && <ErrorBanner message={error} />}
      {message && (
        <div className="rounded-md border border-emerald-500/30 bg-emerald-500/10 px-4 py-2.5 text-xs text-emerald-200">
          {message}
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Card className="space-y-3">
          <h2 className="text-sm font-semibold text-zinc-100">Organization Profile</h2>
          <form
            className="space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setMessage(null);
              setError(null);
              updateOrgMutation.mutate();
            }}
          >
            <input
              value={orgName}
              onChange={(e) => setOrgName(e.target.value)}
              disabled={!can(Permission.ORG_UPDATE)}
              className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 disabled:opacity-60"
            />
            {can(Permission.ORG_UPDATE) && (
              <Button type="submit" disabled={updateOrgMutation.isPending}>
                Save Organization
              </Button>
            )}
          </form>
        </Card>

        {can(Permission.WORKSPACE_CREATE) && (
          <Card className="space-y-3">
            <h2 className="text-sm font-semibold text-zinc-100">Create Workspace</h2>
            <form
              className="space-y-3"
              onSubmit={(e) => {
                e.preventDefault();
                setMessage(null);
                setError(null);
                createWsMutation.mutate();
              }}
            >
              <input
                value={wsName}
                onChange={(e) => setWsName(e.target.value)}
                placeholder="Engineering"
                className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
                required
              />
              <input
                value={wsSlug}
                onChange={(e) => setWsSlug(e.target.value)}
                placeholder="engineering"
                pattern="[a-z0-9-]+"
                className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm text-zinc-100"
                required
              />
              <Button type="submit" disabled={createWsMutation.isPending}>
                Create Workspace
              </Button>
            </form>
          </Card>
        )}
      </div>
    </div>
  );
}
