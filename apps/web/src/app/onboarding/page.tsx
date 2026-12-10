'use client';

import { useMutation } from '@tanstack/react-query';
import { useRouter, useSearchParams } from 'next/navigation';
import React, { Suspense, useEffect, useState } from 'react';
import { AuthErrorState } from '../../components/auth-error-state';
import { Button, Card, ErrorBanner, LoadingSkeleton, PageHeader } from '../../components/ui/primitives';
import { apiFetch, ApiClientError } from '../../lib/api';
import { useNexusAuth } from '../../lib/auth-context';
import { buildSignInUrl, sanitizeRedirectUrl } from '../../lib/auth-redirect';
import { useTenant } from '../../lib/tenant-context';
import type { OrganizationDto, WorkspaceDto } from '../../lib/types';

function OnboardingContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectUrl = sanitizeRedirectUrl(searchParams.get('redirect_url'), '/app/command');
  const { isLoaded, isSignedIn, getToken, signOutSession } = useNexusAuth();
  const {
    organizations,
    isLoading: isTenantLoading,
    error: tenantError,
    setActiveTenant,
    refreshOrganizations,
    retry,
  } = useTenant();

  const [orgName, setOrgName] = useState('');
  const [orgSlug, setOrgSlug] = useState('');
  const [wsName, setWsName] = useState('Operations');
  const [inviteToken, setInviteToken] = useState('');
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (tenantError instanceof ApiClientError && tenantError.status === 401) {
      void signOutSession().then(() => router.replace(buildSignInUrl(redirectUrl)));
      return;
    }
    if (isLoaded && !isSignedIn) {
      router.replace(buildSignInUrl(redirectUrl));
    } else if (
      isLoaded &&
      isSignedIn &&
      !isTenantLoading &&
      !tenantError &&
      organizations.length > 0
    ) {
      router.replace(redirectUrl);
    }
  }, [
    isLoaded,
    isSignedIn,
    isTenantLoading,
    organizations.length,
    redirectUrl,
    router,
    signOutSession,
    tenantError,
  ]);

  const createOrgMutation = useMutation({
    mutationFn: async () => {
      const token = await getToken();
      const res = await apiFetch<{
        organization: OrganizationDto;
        defaultWorkspace: WorkspaceDto;
      }>('/orgs', {
        method: 'POST',
        token,
        body: {
          name: orgName.trim(),
          slug: orgSlug.trim().toLowerCase(),
          defaultWorkspaceName: wsName.trim() || 'Operations',
        },
      });
      return res.data;
    },
    onSuccess: async (data) => {
      setActiveTenant(data.organization.id, data.defaultWorkspace.id);
      await refreshOrganizations();
      router.push(redirectUrl);
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Failed to create organization');
    },
  });

  const acceptInviteMutation = useMutation({
    mutationFn: async () => {
      const token = await getToken();
      return apiFetch('/invitations/accept', {
        method: 'POST',
        token,
        body: { token: inviteToken.trim() },
      });
    },
    onSuccess: async () => {
      await refreshOrganizations();
      router.push(redirectUrl);
    },
    onError: (err) => {
      setError(err instanceof ApiClientError ? err.message : 'Failed to accept invitation');
    },
  });

  if (tenantError && !(tenantError instanceof ApiClientError && tenantError.status === 401)) {
    return (
      <AuthErrorState
        title="Unable to Load Account Profile"
        message={tenantError.message || 'Failed to verify your account with NEXUS API.'}
        onRetry={() => void retry()}
        onSignOut={async () => {
          await signOutSession();
          router.replace('/sign-in');
        }}
      />
    );
  }

  if (!isLoaded || !isSignedIn || isTenantLoading || organizations.length > 0) {
    return (
      <div className="mx-auto max-w-3xl p-8">
        <LoadingSkeleton rows={5} />
      </div>
    );
  }

  return (
    <div className="mx-auto min-h-screen max-w-3xl px-6 py-12">
      <div className="flex items-start justify-between gap-4">
        <PageHeader
          title="Organization & Workspace Onboarding"
          description="Create a new organization or accept an invitation to join an existing workspace."
        />
        <Button
          type="button"
          variant="secondary"
          onClick={async () => {
            await signOutSession();
            router.replace('/sign-in');
          }}
        >
          Sign out
        </Button>
      </div>

      {error && (
        <div className="mb-6">
          <ErrorBanner message={error} />
        </div>
      )}

      <div className="grid gap-6 md:grid-cols-2">
        <Card>
          <h2 className="text-base font-semibold text-zinc-100">Create Organization</h2>
          <p className="mt-1 text-xs text-zinc-400">
            You will be assigned the OWNER role and a default workspace will be provisioned.
          </p>
          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              createOrgMutation.mutate();
            }}
          >
            <div>
              <label className="mb-1 block text-xs text-zinc-300" htmlFor="org-name">
                Organization Name
              </label>
              <input
                id="org-name"
                value={orgName}
                onChange={(e) => {
                  const val = e.target.value;
                  setOrgName(val);
                  if (!orgSlug) {
                    setOrgSlug(
                      val
                        .toLowerCase()
                        .replace(/[^a-z0-9]+/g, '-')
                        .replace(/^-|-$/g, ''),
                    );
                  }
                }}
                placeholder="Acme Operations"
                className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-300" htmlFor="org-slug">
                Slug
              </label>
              <input
                id="org-slug"
                value={orgSlug}
                onChange={(e) => setOrgSlug(e.target.value)}
                placeholder="acme-ops"
                pattern="[a-z0-9-]+"
                className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
                required
              />
            </div>
            <div>
              <label className="mb-1 block text-xs text-zinc-300" htmlFor="ws-name">
                Default Workspace Name
              </label>
              <input
                id="ws-name"
                value={wsName}
                onChange={(e) => setWsName(e.target.value)}
                className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
                required
              />
            </div>
            <Button type="submit" disabled={createOrgMutation.isPending} className="w-full">
              {createOrgMutation.isPending ? 'Creating...' : 'Create Organization'}
            </Button>
          </form>
        </Card>

        <Card>
          <h2 className="text-base font-semibold text-zinc-100">Accept Invitation</h2>
          <p className="mt-1 text-xs text-zinc-400">
            Paste the invitation token shared by your organization administrator.
          </p>
          <form
            className="mt-4 space-y-3"
            onSubmit={(e) => {
              e.preventDefault();
              setError(null);
              acceptInviteMutation.mutate();
            }}
          >
            <div>
              <label className="mb-1 block text-xs text-zinc-300" htmlFor="invite-token">
                Invitation Token
              </label>
              <input
                id="invite-token"
                value={inviteToken}
                onChange={(e) => setInviteToken(e.target.value)}
                placeholder="Paste invitation token"
                className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 font-mono text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
                required
              />
            </div>
            <Button
              type="submit"
              variant="secondary"
              disabled={acceptInviteMutation.isPending}
              className="w-full"
            >
              {acceptInviteMutation.isPending ? 'Joining...' : 'Join Organization'}
            </Button>
          </form>
        </Card>
      </div>
    </div>
  );
}

export default function OnboardingPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-3xl p-8">
          <LoadingSkeleton rows={5} />
        </div>
      }
    >
      <OnboardingContent />
    </Suspense>
  );
}
