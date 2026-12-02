'use client';

import { OrgRole, Permission } from '@nexus/shared';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { UserPlus } from 'lucide-react';
import React, { useState } from 'react';
import {
  Button,
  Card,
  ErrorBanner,
  LoadingSkeleton,
  PageHeader,
  StatusPill,
} from '../../../components/ui/primitives';
import { apiFetch, ApiClientError } from '../../../lib/api';
import { useNexusAuth } from '../../../lib/auth-context';
import { useTenant } from '../../../lib/tenant-context';
import type { MemberDto } from '../../../lib/types';

export default function TeamPage() {
  const { getToken } = useNexusAuth();
  const { activeOrg, activeWorkspace, can, role: myRole } = useTenant();
  const queryClient = useQueryClient();

  const [email, setEmail] = useState('');
  const [inviteRole, setInviteRole] = useState<OrgRole>(OrgRole.MEMBER);
  const [lastToken, setLastToken] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const opts = { organizationId: activeOrg?.id, workspaceId: activeWorkspace?.id };

  const membersQuery = useQuery({
    queryKey: ['members', activeOrg?.id],
    enabled: Boolean(activeOrg && activeWorkspace),
    queryFn: async () => {
      const token = await getToken();
      const res = await apiFetch<MemberDto[]>('/members', { token, ...opts });
      return res.data;
    },
  });

  const inviteMutation = useMutation({
    mutationFn: async () => {
      const token = await getToken();
      const res = await apiFetch<{ inviteToken: string }>('/invitations', {
        method: 'POST',
        token,
        ...opts,
        body: { email: email.trim(), role: inviteRole },
      });
      return res.data;
    },
    onSuccess: (data) => {
      setEmail('');
      setError(null);
      setLastToken(data.inviteToken);
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Invitation failed');
    },
  });

  const roleMutation = useMutation({
    mutationFn: async ({ memberId, role }: { memberId: string; role: OrgRole }) => {
      const token = await getToken();
      return apiFetch(`/members/${memberId}/role`, {
        method: 'PATCH',
        token,
        ...opts,
        body: { role },
      });
    },
    onSuccess: async () => {
      setError(null);
      await queryClient.invalidateQueries({ queryKey: ['members'] });
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Role update failed');
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Team & Roles"
        description="Single-tier organization RBAC governing access across all workspaces."
      />

      {error && <ErrorBanner message={error} />}

      {lastToken && (
        <Card className="border-emerald-500/30 bg-emerald-500/5">
          <p className="text-xs font-medium text-emerald-200">
            Invitation created. Share this token with the invitee:
          </p>
          <p className="mt-1 break-all font-mono text-xs text-emerald-300">{lastToken}</p>
        </Card>
      )}

      {can(Permission.MEMBER_INVITE) && (
        <Card>
          <h2 className="text-sm font-semibold text-zinc-100">Invite Member</h2>
          <form
            className="mt-3 grid gap-3 sm:grid-cols-4"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              inviteMutation.mutate();
            }}
          >
            <input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="colleague@company.com"
              className="rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 sm:col-span-2"
              required
            />
            <select
              value={inviteRole}
              onChange={(e) => setInviteRole(e.target.value as OrgRole)}
              className="rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100"
            >
              <option value={OrgRole.ADMIN}>ADMIN</option>
              <option value={OrgRole.MANAGER}>MANAGER</option>
              <option value={OrgRole.MEMBER}>MEMBER</option>
              <option value={OrgRole.VIEWER}>VIEWER</option>
            </select>
            <Button type="submit" disabled={inviteMutation.isPending}>
              <UserPlus className="h-4 w-4" /> Send Invite
            </Button>
          </form>
        </Card>
      )}

      {membersQuery.isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : (
        <Card className="space-y-3">
          <h2 className="text-sm font-semibold text-zinc-100">Organization Members</h2>
          <div className="divide-y divide-zinc-800">
            {(membersQuery.data ?? []).map((m) => (
              <div key={m.id} className="flex flex-wrap items-center justify-between gap-3 py-3">
                <div>
                  <p className="text-sm font-medium text-zinc-100">{m.user.name}</p>
                  <p className="text-xs text-zinc-400">{m.user.email}</p>
                </div>
                <div className="flex items-center gap-3">
                  <StatusPill value={m.role} />
                  {can(Permission.MEMBER_UPDATE_ROLE) && (
                    <select
                      value={m.role}
                      aria-label={`Change role for ${m.user.email}`}
                      onChange={(e) =>
                        roleMutation.mutate({
                          memberId: m.id,
                          role: e.target.value as OrgRole,
                        })
                      }
                      className="rounded border border-zinc-700 bg-zinc-950 px-2 py-1 text-xs text-zinc-200"
                    >
                      {Object.values(OrgRole)
                        .filter((r) => r !== OrgRole.OWNER || myRole === OrgRole.OWNER)
                        .map((r) => (
                          <option key={r} value={r}>
                            {r}
                          </option>
                        ))}
                    </select>
                  )}
                </div>
              </div>
            ))}
          </div>
        </Card>
      )}
    </div>
  );
}
