'use client';

import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Check } from 'lucide-react';
import {
  Button,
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
import type { NotificationDto } from '../../../lib/types';

export default function NotificationsPage() {
  const { getToken } = useNexusAuth();
  const { activeOrg, activeWorkspace } = useTenant();
  const queryClient = useQueryClient();
  const opts = { organizationId: activeOrg?.id, workspaceId: activeWorkspace?.id };

  const query = useQuery({
    queryKey: ['notifications', activeOrg?.id, activeWorkspace?.id],
    enabled: Boolean(activeOrg && activeWorkspace),
    queryFn: async () => {
      const token = await getToken();
      const res = await apiFetch<NotificationDto[]>('/notifications', { token, ...opts });
      return res.data;
    },
  });

  const markReadMutation = useMutation({
    mutationFn: async (id: string) => {
      const token = await getToken();
      return apiFetch(`/notifications/${id}/read`, { method: 'PATCH', token, ...opts });
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['notifications'] });
    },
  });

  return (
    <div className="space-y-6">
      <PageHeader
        title="Notifications"
        description="Workflow completions, approval decisions, and operational alerts."
      />

      {query.isLoading ? (
        <LoadingSkeleton rows={3} />
      ) : query.error ? (
        <ErrorBanner
          message="Failed to load notifications"
          onRetry={() => void query.refetch()}
        />
      ) : (query.data ?? []).length === 0 ? (
        <EmptyState
          title="All caught up"
          description="You have no notifications in this organization."
        />
      ) : (
        <div className="space-y-2.5">
          {(query.data ?? []).map((n) => (
            <Card key={n.id} className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <div className="flex items-center gap-2">
                  <StatusPill value={n.type} />
                  <span className="text-sm font-medium text-zinc-100">{n.title}</span>
                </div>
                <p className="mt-1 text-xs text-zinc-300">{n.message}</p>
                <p className="mt-1 font-mono text-[11px] text-zinc-500">
                  {new Date(n.createdAt).toLocaleString()}
                </p>
              </div>
              {!n.readAt && (
                <Button
                  size="sm"
                  variant="secondary"
                  onClick={() => markReadMutation.mutate(n.id)}
                >
                  <Check className="h-3.5 w-3.5" /> Mark Read
                </Button>
              )}
            </Card>
          ))}
        </div>
      )}
    </div>
  );
}
