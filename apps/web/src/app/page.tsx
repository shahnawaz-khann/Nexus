'use client';

import { ArrowRight, CheckCircle2, Lock, ShieldCheck, Terminal, Workflow } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { LoadingSkeleton } from '../components/ui/primitives';
import { useNexusAuth } from '../lib/auth-context';

export default function LandingPage() {
  const router = useRouter();
  const { isLoaded, isSignedIn } = useNexusAuth();

  useEffect(() => {
    if (isLoaded && isSignedIn) {
      router.replace('/app/command');
    }
  }, [isLoaded, isSignedIn, router]);

  if (isLoaded && isSignedIn) {
    return (
      <div className="mx-auto max-w-5xl p-8">
        <LoadingSkeleton rows={5} />
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-50">
      <header className="border-b border-zinc-800/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <div className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-600 font-mono text-sm font-bold text-white">
              N
            </div>
            <span className="text-base font-semibold tracking-tight">NEXUS</span>
          </div>
          <div className="flex items-center gap-3">
            <Link
              href="/sign-in"
              className="rounded-md px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-900 hover:text-zinc-50"
            >
              Sign in
            </Link>
            <Link
              href="/sign-up"
              className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-indigo-500"
            >
              Get started
              <ArrowRight className="h-3.5 w-3.5" />
            </Link>
          </div>
        </div>
      </header>

      <main className="mx-auto max-w-6xl px-6 py-20">
        <div className="max-w-3xl space-y-6">
          <p className="inline-flex items-center gap-2 rounded-full border border-indigo-500/30 bg-indigo-500/10 px-3 py-1 font-mono text-xs text-indigo-300">
            WebIntentOS • Intent-Native Business Operations
          </p>
          <h1 className="text-4xl font-semibold tracking-tight text-zinc-50 sm:text-5xl">
            Your Intent. Your Workflow. Executed.
          </h1>
          <p className="text-base leading-relaxed text-zinc-400">
            NEXUS replaces manual menu navigation with a deterministic, auditable execution
            engine. Express business objectives in natural language—NEXUS resolves real records,
            enforces RBAC and approvals, mutates state atomically, and verifies every outcome
            against PostgreSQL.
          </p>
          <div className="flex flex-wrap items-center gap-3 pt-2">
            <Link
              href="/app/command"
              className="inline-flex items-center gap-2 rounded-md bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
            >
              <Terminal className="h-4 w-4" />
              Open Command Center
            </Link>
            <Link
              href="/sign-in"
              className="inline-flex items-center gap-2 rounded-md border border-zinc-700 bg-zinc-900 px-5 py-2.5 text-sm font-medium text-zinc-200 hover:bg-zinc-800"
            >
              Sign in to Workspace
            </Link>
          </div>
        </div>

        <section className="mt-20 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-5">
            <Workflow className="mb-3 h-5 w-5 text-indigo-400" />
            <h2 className="text-sm font-semibold text-zinc-100">Plan-Time Resolution</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
              Every target ID and optimistic concurrency version is resolved before preview and
              locked into a SHA-256 plan hash.
            </p>
          </div>
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-5">
            <Lock className="mb-3 h-5 w-5 text-amber-400" />
            <h2 className="text-sm font-semibold text-zinc-100">Approval &amp; RBAC Gates</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
              Single-tier organization RBAC with separation-of-duties enforcement on high-risk
              actions.
            </p>
          </div>
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-5">
            <CheckCircle2 className="mb-3 h-5 w-5 text-emerald-400" />
            <h2 className="text-sm font-semibold text-zinc-100">Verified Mutations</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
              Atomic step transactions paired with read-only post-commit database verification.
            </p>
          </div>
          <div className="rounded-lg border border-zinc-800 bg-zinc-900/50 p-5">
            <ShieldCheck className="mb-3 h-5 w-5 text-sky-400" />
            <h2 className="text-sm font-semibold text-zinc-100">Append-Only Audit Trail</h2>
            <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
              Immutable audit records capturing actor, action, correlation ID, and verification
              status.
            </p>
          </div>
        </section>
      </main>
    </div>
  );
}
