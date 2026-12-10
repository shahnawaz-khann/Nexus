'use client';

import Link from 'next/link';
import React from 'react';
import { useNexusAuth } from '../lib/auth-context';
import { buildSignInUrl, sanitizeRedirectUrl } from '../lib/auth-redirect';

interface ProtectedLinkProps extends Omit<React.ComponentProps<typeof Link>, 'href'> {
  href: string;
}

/**
 * Centralizes protected navigation from public pages:
 * - Unauthenticated visitors are routed to /sign-in?redirect_url=<target>
 * - Authenticated visitors navigate directly to the protected target
 * - While auth state is still loading, falls back to the protected target (AppShellLayout also enforces auth)
 */
export function ProtectedLink({ href, children, ...rest }: ProtectedLinkProps) {
  const { isLoaded, isSignedIn } = useNexusAuth();
  const safeTarget = sanitizeRedirectUrl(href);
  const resolvedHref = isLoaded && !isSignedIn ? buildSignInUrl(safeTarget) : safeTarget;

  return (
    <Link href={resolvedHref} {...rest}>
      {children}
    </Link>
  );
}
