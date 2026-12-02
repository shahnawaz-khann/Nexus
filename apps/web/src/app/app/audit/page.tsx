'use client';

import { Permission } from '@nexus/shared';
import { useQuery } from '@tanstack/react-query';
import {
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
import type { AuditLogDto } from '../../../lib/types';

export default function AuditLogsPage() {
  const { getToken } = useNexusAuth();
  const { activeOrg, activeWorkspace, can } = useTenant();
  const opts = { organizationId: activeOrg?.id, workspaceId: activeWorkspace?.id };

  const hasAccess = can(Permission.AUDIT_READ);

  const auditQuery = useQuery({
    queryKey: ['audit-logs', activeOrg?.id, activeWorkspace?.id],
    enabled: Boolean(activeOrg && activeWorkspace && hasAccess),
    queryFn: async () => {
      const token = await getToken();
      const res = await apiFetch<AuditLogDto[]>('/audit-logs?page=1&pageSize=50', {
        token,
        ...opts,
      });
      return res.data;
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Audit Logs"
        description="Append-only, server-generated audit trail for all workspace mutations and decisions."
      />

      {!hasAccess ? (
        <Card>
          <p className="text-sm text-amber-300">
            Unauthorized: Audit logs require MANAGER, ADMIN, or OWNER role.
          </p>
        </Card>
      ) : auditQuery.isLoading ? (
        <LoadingSkeleton rows={4} />
      ) : auditQuery.error ? (
        <ErrorBanner
          message={
            auditQuery.error instanceof ApiClientError
              ? auditQuery.error.message
              : 'Failed to load audit logs'
          }
          onRetry={() => void auditQuery.refetch()}
        />
      ) : (auditQuery.data ?? []).length === 0 ? (
        <EmptyState title="No audit events" description="Actions in this workspace will appear here." />
      ) : (
        <div className="overflow-x-auto rounded-lg border border-zinc-800">
          <table className="w-full text-left text-xs">
            <thead className="border-b border-zinc-800 bg-zinc-900/80 font-mono text-zinc-400">
              <tr>
                <th className="px-4 py-3">Timestamp</th>
                <th className="px-4 py-3">Action</th>
                <th className="px-4 py-3">Status</th>
                <th className="px-4 py-3">Actor</th>
                <th className="px-4 py-3">Summary</th>
                <th className="px-4 py-3">Correlation</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-zinc-800 bg-zinc-950/60">
              {(auditQuery.data ?? []).map((log) => (
                <tr key={log.id}>
                  <td className="whitespace-nowrap px-4 py-3 font-mono text-[11px] text-zinc-400">
                    {new Date(log.createdAt).toLocaleString()}
                  </td>
                  <td className="px-4 py-3 font-mono text-indigo-300">{log.action}</td>
                  <td className="px-4 py-3">
                    <StatusPill value={log.status} />
                  </td>
                  <td className="px-4 py-3 text-zinc-300">{log.actor?.email ?? log.actorId}</td>
                  <td className="px-4 py-3 text-zinc-200">{log.summary}</td>
                  <td className="px-4 py-3 font-mono text-[11px] text-zinc-500">
                    {log.correlationId.slice(0, 8)}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </div>
  );
}
