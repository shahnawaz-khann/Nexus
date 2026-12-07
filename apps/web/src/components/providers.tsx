'use client';

import { ClerkProvider } from '@clerk/nextjs';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import React, { useState } from 'react';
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
            staleTime: 10_000,
            retry: 1,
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
