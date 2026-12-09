'use client';

import { hasPermission, OrgRole, Permission } from '@nexus/shared';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import React, { createContext, useCallback, useContext, useEffect, useRef, useState } from 'react';
import { apiFetch } from './api';
import { useNexusAuth } from './auth-context';
import type { OrganizationDto, UserProfileDto, WorkspaceDto } from './types';

const ORG_KEY = 'nexus_active_org_id';
const WS_KEY = 'nexus_active_ws_id';
const OWNER_KEY = 'nexus_active_tenant_user_id';

function clearPersistedTenantSelection(): void {
  window.localStorage.removeItem(ORG_KEY);
  window.localStorage.removeItem(WS_KEY);
  window.localStorage.removeItem(OWNER_KEY);
}

interface TenantContextValue {
  me: UserProfileDto | null;
  organizations: OrganizationDto[];
  activeOrg: OrganizationDto | null;
  activeWorkspace: WorkspaceDto | null;
  role: OrgRole | null;
  isLoading: boolean;
  error: Error | null;
  setActiveTenant: (orgId: string, workspaceId: string) => void;
  refreshOrganizations: () => Promise<void>;
  retry: () => Promise<void>;
  can: (permission: Permission) => boolean;
}

const TenantContext = createContext<TenantContextValue | null>(null);

export function TenantProvider({ children }: { children: React.ReactNode }) {
  const queryClient = useQueryClient();
  const { isLoaded, isSignedIn, userId, getToken } = useNexusAuth();
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const [selectedWsId, setSelectedWsId] = useState<string | null>(null);
  const previousUserIdRef = useRef<string | null>(null);

  // Enforce ownership of persisted tenant selections across reloads, browser restarts, sign-out, and account switches
  useEffect(() => {
    if (!isLoaded) return;

    const prevUserId = previousUserIdRef.current;

    if (!isSignedIn || !userId) {
      if (prevUserId !== null) {
        clearPersistedTenantSelection();
        setSelectedOrgId(null);
        setSelectedWsId(null);
        void queryClient.cancelQueries({ queryKey: ['me'] });
        void queryClient.cancelQueries({ queryKey: ['orgs'] });
        queryClient.removeQueries({ queryKey: ['me'] });
        queryClient.removeQueries({ queryKey: ['orgs'] });
      }
      previousUserIdRef.current = null;
      return;
    }

    const storedOwner = window.localStorage.getItem(OWNER_KEY);
    const hasUnownedOrForeignSelection =
      (storedOwner !== null && storedOwner !== userId) ||
      (storedOwner === null &&
        (window.localStorage.getItem(ORG_KEY) !== null ||
          window.localStorage.getItem(WS_KEY) !== null));

    const switchedAccount = prevUserId !== null && prevUserId !== userId;

    if (switchedAccount || hasUnownedOrForeignSelection) {
      clearPersistedTenantSelection();
      setSelectedOrgId(null);
      setSelectedWsId(null);
      const isOtherUserQuery = (query: { queryKey: readonly unknown[] }) =>
        query.queryKey[1] !== userId;
      void queryClient.cancelQueries({ queryKey: ['me'], predicate: isOtherUserQuery });
      void queryClient.cancelQueries({ queryKey: ['orgs'], predicate: isOtherUserQuery });
      queryClient.removeQueries({ queryKey: ['me'], predicate: isOtherUserQuery });
      queryClient.removeQueries({ queryKey: ['orgs'], predicate: isOtherUserQuery });
    } else if (storedOwner === userId) {
      setSelectedOrgId(window.localStorage.getItem(ORG_KEY));
      setSelectedWsId(window.localStorage.getItem(WS_KEY));
    }

    previousUserIdRef.current = userId;
  }, [isLoaded, isSignedIn, queryClient, userId]);

  const queryEnabled = isLoaded && isSignedIn && Boolean(userId);

  const meQuery = useQuery({
    queryKey: ['me', userId],
    enabled: queryEnabled,
    queryFn: async ({ signal }) => {
      const token = await getToken();
      const res = await apiFetch<UserProfileDto>('/me', { token, signal });
      return res.data;
    },
  });

  const orgsQuery = useQuery({
    queryKey: ['orgs', userId],
    enabled: queryEnabled,
    queryFn: async ({ signal }) => {
      const token = await getToken();
      const res = await apiFetch<OrganizationDto[]>('/orgs', { token, signal });
      return res.data;
    },
  });

  const organizations = orgsQuery.data ?? [];
  const activeOrg =
    organizations.find((o) => o.id === selectedOrgId) ?? organizations[0] ?? null;
  const activeWorkspace =
    activeOrg?.workspaces.find((w) => w.id === selectedWsId) ??
    activeOrg?.workspaces[0] ??
    null;

  useEffect(() => {
    if (isSignedIn && userId && activeOrg && activeWorkspace) {
      window.localStorage.setItem(ORG_KEY, activeOrg.id);
      window.localStorage.setItem(WS_KEY, activeWorkspace.id);
      window.localStorage.setItem(OWNER_KEY, userId);
    }
  }, [activeOrg, activeWorkspace, isSignedIn, userId]);

  const setActiveTenant = useCallback(
    (orgId: string, workspaceId: string) => {
      setSelectedOrgId(orgId);
      setSelectedWsId(workspaceId);
      if (userId) {
        window.localStorage.setItem(ORG_KEY, orgId);
        window.localStorage.setItem(WS_KEY, workspaceId);
        window.localStorage.setItem(OWNER_KEY, userId);
      }
    },
    [userId],
  );

  const refreshOrganizations = useCallback(async () => {
    await orgsQuery.refetch();
  }, [orgsQuery]);

  const retry = useCallback(async () => {
    await Promise.all([meQuery.refetch(), orgsQuery.refetch()]);
  }, [meQuery, orgsQuery]);

  const can = useCallback(
    (permission: Permission) => {
      if (!activeOrg) return false;
      return hasPermission(activeOrg.role, permission);
    },
    [activeOrg],
  );

  return (
    <TenantContext.Provider
      value={{
        me: meQuery.data ?? null,
        organizations,
        activeOrg,
        activeWorkspace,
        role: activeOrg?.role ?? null,
        isLoading: !isLoaded || (isSignedIn && (meQuery.isLoading || orgsQuery.isLoading)),
        error: (meQuery.error as Error | null) ?? (orgsQuery.error as Error | null),
        setActiveTenant,
        refreshOrganizations,
        retry,
        can,
      }}
    >
      {children}
    </TenantContext.Provider>
  );
}

export function useTenant(): TenantContextValue {
  const ctx = useContext(TenantContext);
  if (!ctx) {
    throw new Error('useTenant must be used inside TenantProvider');
  }
  return ctx;
}
