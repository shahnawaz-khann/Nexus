'use client';

import { useQuery } from '@tanstack/react-query';
import {
  Activity,
  Bell,
  CheckSquare,
  FileBarChart2,
  FolderKanban,
  LayoutDashboard,
  LogOut,
  Menu,
  ScrollText,
  Settings,
  ShieldCheck,
  Terminal,
  Users,
  X,
} from 'lucide-react';
import Link from 'next/link';
import { usePathname, useRouter } from 'next/navigation';
import React, { useEffect, useState } from 'react';
import { AuthErrorState } from '../../components/auth-error-state';
import { LoadingSkeleton, StatusPill } from '../../components/ui/primitives';
import { apiFetch, ApiClientError } from '../../lib/api';
import { useNexusAuth } from '../../lib/auth-context';
import { buildOnboardingUrl, buildSignInUrl } from '../../lib/auth-redirect';
import { useTenant } from '../../lib/tenant-context';
import type { NotificationDto } from '../../lib/types';

const NAV_ITEMS = [
  { href: '/app/command', label: 'Command Center', icon: Terminal },
  { href: '/app/dashboard', label: 'Dashboard', icon: LayoutDashboard },
  { href: '/app/projects', label: 'Projects', icon: FolderKanban },
  { href: '/app/tasks', label: 'Tasks', icon: CheckSquare },
  { href: '/app/approvals', label: 'Approvals', icon: ShieldCheck },
  { href: '/app/executions', label: 'Executions', icon: Activity },
  { href: '/app/reports', label: 'Reports', icon: FileBarChart2 },
  { href: '/app/audit', label: 'Audit Logs', icon: ScrollText },
  { href: '/app/team', label: 'Team', icon: Users },
  { href: '/app/notifications', label: 'Notifications', icon: Bell },
  { href: '/app/settings', label: 'Settings', icon: Settings },
];

export default function AppShellLayout({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { isLoaded, isSignedIn, getToken, signOutSession } = useNexusAuth();
  const {
    me,
    organizations,
    activeOrg,
    activeWorkspace,
    role,
    isLoading,
    error,
    setActiveTenant,
    retry,
  } = useTenant();
  const [mobileOpen, setMobileOpen] = useState(false);

  useEffect(() => {
    if (error instanceof ApiClientError && error.status === 401) {
      void signOutSession().then(() => router.replace(buildSignInUrl(pathname)));
      return;
    }
    if (isLoaded && !isSignedIn) {
      router.replace(buildSignInUrl(pathname));
    } else if (isLoaded && isSignedIn && !isLoading && !error && organizations.length === 0) {
      router.replace(buildOnboardingUrl(pathname));
    }
  }, [error, isLoaded, isSignedIn, isLoading, organizations.length, pathname, router, signOutSession]);

  const notificationsQuery = useQuery({
    queryKey: ['notifications', activeOrg?.id, activeWorkspace?.id],
    enabled: Boolean(activeOrg && activeWorkspace && isSignedIn),
    queryFn: async () => {
      const token = await getToken();
      const res = await apiFetch<NotificationDto[]>('/notifications', {
        token,
        organizationId: activeOrg?.id,
        workspaceId: activeWorkspace?.id,
      });
      return res.data;
    },
  });

  const unreadCount = (notificationsQuery.data ?? []).filter((n) => !n.readAt).length;

  if (error && !(error instanceof ApiClientError && error.status === 401)) {
    return (
      <AuthErrorState
        title="Unable to Load Your Workspace"
        message={error.message || 'Failed to authenticate with NEXUS API.'}
        onRetry={() => void retry()}
        onSignOut={async () => {
          await signOutSession();
          router.replace('/sign-in');
        }}
      />
    );
  }

  if (!isLoaded || !isSignedIn || isLoading || !activeOrg || !activeWorkspace) {
    return (
      <div className="mx-auto max-w-5xl p-8">
        <LoadingSkeleton rows={5} />
      </div>
    );
  }

  const sidebarContent = (
    <div className="flex h-full flex-col justify-between p-4">
      <div className="space-y-5">
        <div className="flex items-center justify-between">
          <Link href="/app/command" className="flex items-center gap-2">
            <div className="flex h-7 w-7 items-center justify-center rounded bg-indigo-600 font-mono text-xs font-bold text-white">
              N
            </div>
            <span className="text-sm font-semibold tracking-tight text-zinc-50">NEXUS</span>
          </Link>
          {role && <StatusPill value={role} />}
        </div>

        <div className="space-y-2 rounded-md border border-zinc-800 bg-zinc-950/70 p-2.5">
          <label className="block font-mono text-[10px] uppercase tracking-wider text-zinc-500">
            Organization / Workspace
          </label>
          <select
            aria-label="Select organization"
            value={activeOrg.id}
            onChange={(e) => {
              const nextOrg = organizations.find((o) => o.id === e.target.value);
              if (nextOrg && nextOrg.workspaces[0]) {
                setActiveTenant(nextOrg.id, nextOrg.workspaces[0].id);
              }
            }}
            className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-100"
          >
            {organizations.map((org) => (
              <option key={org.id} value={org.id}>
                {org.name} ({org.role})
              </option>
            ))}
          </select>
          <select
            aria-label="Select workspace"
            value={activeWorkspace.id}
            onChange={(e) => setActiveTenant(activeOrg.id, e.target.value)}
            className="w-full rounded border border-zinc-800 bg-zinc-900 px-2 py-1 text-xs text-zinc-300"
          >
            {activeOrg.workspaces.map((ws) => (
              <option key={ws.id} value={ws.id}>
                {ws.name}
              </option>
            ))}
          </select>
        </div>

        <nav className="space-y-1" aria-label="Main navigation">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = pathname === item.href || pathname.startsWith(`${item.href}/`);
            return (
              <Link
                key={item.href}
                href={item.href}
                onClick={() => setMobileOpen(false)}
                className={`flex items-center justify-between rounded-md px-2.5 py-2 text-xs font-medium transition-colors ${
                  active
                    ? 'bg-indigo-600/20 text-indigo-300'
                    : 'text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100'
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <Icon className="h-4 w-4" />
                  {item.label}
                </span>
                {item.href === '/app/notifications' && unreadCount > 0 && (
                  <span className="rounded-full bg-indigo-600 px-1.5 py-0.5 font-mono text-[10px] text-white">
                    {unreadCount}
                  </span>
                )}
              </Link>
            );
          })}
        </nav>
      </div>

      <div className="border-t border-zinc-800 pt-3">
        <div className="mb-2 px-1">
          <p className="truncate text-xs font-medium text-zinc-200">{me?.name}</p>
          <p className="truncate text-[11px] text-zinc-500">{me?.email}</p>
        </div>
        <button
          type="button"
          onClick={async () => {
            await signOutSession();
            router.push('/sign-in');
          }}
          className="flex w-full items-center gap-2 rounded-md px-2.5 py-1.5 text-xs text-zinc-400 hover:bg-zinc-900 hover:text-zinc-100"
        >
          <LogOut className="h-3.5 w-3.5" />
          Sign out
        </button>
      </div>
    </div>
  );

  return (
    <div className="flex min-h-screen bg-zinc-950 text-zinc-100">
      <aside className="hidden w-64 shrink-0 border-r border-zinc-800 bg-zinc-900/40 md:block">
        {sidebarContent}
      </aside>

      {mobileOpen && (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div className="w-64 border-r border-zinc-800 bg-zinc-950">{sidebarContent}</div>
          <div
            className="flex-1 bg-black/60"
            onClick={() => setMobileOpen(false)}
            aria-hidden="true"
          />
        </div>
      )}

      <div className="flex min-w-0 flex-1 flex-col">
        <header className="flex items-center justify-between border-b border-zinc-800 px-4 py-3 md:hidden">
          <button
            type="button"
            onClick={() => setMobileOpen(!mobileOpen)}
            aria-label="Toggle menu"
            className="rounded p-1.5 text-zinc-300 hover:bg-zinc-900"
          >
            {mobileOpen ? <X className="h-5 w-5" /> : <Menu className="h-5 w-5" />}
          </button>
          <span className="font-mono text-xs font-semibold text-zinc-200">
            {activeOrg.name} / {activeWorkspace.name}
          </span>
        </header>

        <main className="mx-auto w-full max-w-6xl flex-1 p-5 sm:p-8">{children}</main>
      </div>
    </div>
  );
}
