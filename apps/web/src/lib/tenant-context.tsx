'use client';

import { hasPermission, OrgRole, Permission } from '@nexus/shared';
import { useQuery } from '@tanstack/react-query';
import React, { createContext, useCallback, useContext, useEffect, useState } from 'react';
import { apiFetch } from './api';
import { useNexusAuth } from './auth-context';
import type { OrganizationDto, UserProfileDto, WorkspaceDto } from './types';

const ORG_KEY = 'nexus_active_org_id';
const WS_KEY = 'nexus_active_ws_id';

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
  can: (permission: Permission) => boolean;
}

const TenantContext = createContext<TenantContextValue | null>(null);

export function TenantProvider({ children }: { children: React.ReactNode }) {
  const { isLoaded, isSignedIn, getToken } = useNexusAuth();
  const [selectedOrgId, setSelectedOrgId] = useState<string | null>(null);
  const [selectedWsId, setSelectedWsId] = useState<string | null>(null);

  useEffect(() => {
    setSelectedOrgId(window.localStorage.getItem(ORG_KEY));
    setSelectedWsId(window.localStorage.getItem(WS_KEY));
  }, []);

  const meQuery = useQuery({
    queryKey: ['me', isSignedIn],
    enabled: isLoaded && isSignedIn,
    queryFn: async () => {
      const token = await getToken();
      const res = await apiFetch<UserProfileDto>('/me', { token });
      return res.data;
    },
  });

  const orgsQuery = useQuery({
    queryKey: ['orgs', isSignedIn],
    enabled: isLoaded && isSignedIn,
    queryFn: async () => {
      const token = await getToken();
      const res = await apiFetch<OrganizationDto[]>('/orgs', { token });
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
    if (activeOrg && activeWorkspace) {
      window.localStorage.setItem(ORG_KEY, activeOrg.id);
      window.localStorage.setItem(WS_KEY, activeWorkspace.id);
    }
  }, [activeOrg, activeWorkspace]);

  const setActiveTenant = useCallback((orgId: string, workspaceId: string) => {
    setSelectedOrgId(orgId);
    setSelectedWsId(workspaceId);
    window.localStorage.setItem(ORG_KEY, orgId);
    window.localStorage.setItem(WS_KEY, workspaceId);
  }, []);

  const refreshOrganizations = useCallback(async () => {
    await orgsQuery.refetch();
  }, [orgsQuery]);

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
        isLoading: !isLoaded || meQuery.isLoading || orgsQuery.isLoading,
        error: (meQuery.error as Error | null) ?? (orgsQuery.error as Error | null),
        setActiveTenant,
        refreshOrganizations,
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
