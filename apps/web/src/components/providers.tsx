'use client';

import { ClerkProvider } from '@clerk/nextjs';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { useState } from 'react';
import { ApiClientError } from '../lib/api';
import {
  ClerkAuthSessionProvider,
  isTestAuthEnabled,
  TestAuthSessionProvider,
} from '../lib/auth-context';
import { getClerkProxyUrl } from '../lib/env';
import { TenantProvider } from '../lib/tenant-context';

export function Providers({ children }: { children: React.ReactNode }) {
  const [queryClient] = useState(
    () =>
      new QueryClient({
        defaultOptions: {
          queries: {
            staleTime: 15_000,
            gcTime: 5 * 60_000,
            refetchOnWindowFocus: false,
            retry: (failureCount, error) => {
              if (error instanceof ApiClientError && error.status < 500 && error.status !== 429) {
                return false;
              }
              return failureCount < 2;
            },
            retryDelay: (attemptIndex) => Math.min(1500 * 2 ** attemptIndex, 4000),
          },
        },
      }),
  );

  const testMode = isTestAuthEnabled();

  const inner = (
    <QueryClientProvider client={queryClient}>
      <TenantProvider>{children}</TenantProvider>
    </QueryClientProvider>
  );

  if (testMode) {
    return <TestAuthSessionProvider>{inner}</TestAuthSessionProvider>;
  }

  const clerkProxyUrl = getClerkProxyUrl();

  return (
    <ClerkProvider proxyUrl={clerkProxyUrl}>
      <ClerkAuthSessionProvider>{inner}</ClerkAuthSessionProvider>
    </ClerkProvider>
  );
}
