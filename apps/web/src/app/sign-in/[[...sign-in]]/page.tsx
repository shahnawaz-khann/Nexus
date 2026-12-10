'use client';

import { SignIn } from '@clerk/nextjs';
import { useRouter, useSearchParams } from 'next/navigation';
import React, { Suspense, useEffect, useState } from 'react';
import { Button, Card, LoadingSkeleton } from '../../../components/ui/primitives';
import { useNexusAuth } from '../../../lib/auth-context';
import { sanitizeRedirectUrl } from '../../../lib/auth-redirect';

function SignInContent() {
  const { isLoaded, isSignedIn, isTestMode, signInTestUser } = useNexusAuth();
  const router = useRouter();
  const searchParams = useSearchParams();
  const redirectUrl = sanitizeRedirectUrl(searchParams.get('redirect_url'), '/app/command');

  const [clerkId, setClerkId] = useState('e2e_owner_1');
  const [email, setEmail] = useState('owner@nexus.test');
  const [name, setName] = useState('Alice Owner');

  useEffect(() => {
    if (isLoaded && isSignedIn) {
      router.replace(redirectUrl);
    }
  }, [isLoaded, isSignedIn, redirectUrl, router]);

  if (!isLoaded || isSignedIn) {
    return (
      <div className="mx-auto max-w-md p-8">
        <LoadingSkeleton rows={4} />
      </div>
    );
  }

  if (!isTestMode) {
    return (
      <div className="flex min-h-screen items-center justify-center bg-zinc-950 p-6">
        <SignIn fallbackRedirectUrl={redirectUrl} />
      </div>
    );
  }

  const handleTestSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    signInTestUser(`test:${clerkId.trim()}:${email.trim()}:${name.trim()}`);
    router.push(redirectUrl);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 p-6">
      <Card className="w-full max-w-md space-y-5">
        <div>
          <p className="font-mono text-xs uppercase tracking-wider text-indigo-400">
            NEXUS Test Auth Mode
          </p>
          <h1 className="mt-1 text-xl font-semibold text-zinc-50">Sign in to NEXUS</h1>
          <p className="mt-1 text-xs text-zinc-400">
            Deterministic test identity for automated E2E &amp; local verification.
          </p>
        </div>

        <form onSubmit={handleTestSubmit} className="space-y-3">
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300" htmlFor="test-clerk-id">
              User Identifier
            </label>
            <input
              id="test-clerk-id"
              value={clerkId}
              onChange={(e) => setClerkId(e.target.value)}
              className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300" htmlFor="test-email">
              Email
            </label>
            <input
              id="test-email"
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
              required
            />
          </div>
          <div>
            <label className="mb-1 block text-xs font-medium text-zinc-300" htmlFor="test-name">
              Display Name
            </label>
            <input
              id="test-name"
              value={name}
              onChange={(e) => setName(e.target.value)}
              className="w-full rounded-md border border-zinc-700 bg-zinc-950 px-3 py-2 text-sm text-zinc-100 focus:border-indigo-500 focus:outline-none"
              required
            />
          </div>
          <Button type="submit" className="w-full">
            Continue to Workspace
          </Button>
        </form>
      </Card>
    </div>
  );
}

export default function SignInPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-md p-8">
          <LoadingSkeleton rows={4} />
        </div>
      }
    >
      <SignInContent />
    </Suspense>
  );
}
