'use client';

import { SignUp } from '@clerk/nextjs';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Suspense, useEffect } from 'react';
import { Card, LoadingSkeleton } from '../../../components/ui/primitives';
import { useNexusAuth } from '../../../lib/auth-context';
import { buildOnboardingUrl, sanitizeRedirectUrl } from '../../../lib/auth-redirect';

function SignUpContent() {
  const router = useRouter();
  const searchParams = useSearchParams();
  const { isLoaded, isSignedIn, isTestMode } = useNexusAuth();
  const redirectUrl = sanitizeRedirectUrl(searchParams.get('redirect_url'), '/app/command');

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
        <SignUp fallbackRedirectUrl={buildOnboardingUrl(redirectUrl)} />
      </div>
    );
  }

  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 p-6">
      <Card className="w-full max-w-md space-y-4 text-center">
        <h1 className="text-lg font-semibold text-zinc-100">Test Auth Mode Active</h1>
        <p className="text-xs text-zinc-400">
          Use the deterministic test sign-in page to create or switch test identities.
        </p>
        <Link
          href={`/sign-in?redirect_url=${encodeURIComponent(redirectUrl)}`}
          className="inline-flex rounded-md bg-indigo-600 px-4 py-2 text-sm font-medium text-white hover:bg-indigo-500"
        >
          Go to Sign In
        </Link>
      </Card>
    </div>
  );
}

export default function SignUpPage() {
  return (
    <Suspense
      fallback={
        <div className="mx-auto max-w-md p-8">
          <LoadingSkeleton rows={4} />
        </div>
      }
    >
      <SignUpContent />
    </Suspense>
  );
}
