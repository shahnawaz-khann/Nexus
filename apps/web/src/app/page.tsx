'use client';

import { ArrowRight, CheckCircle2, Lock, LogOut, ShieldCheck, Terminal, Workflow } from 'lucide-react';
import Link from 'next/link';
import { ProtectedLink } from '../components/protected-link';
import { useNexusAuth } from '../lib/auth-context';

const FEATURE_CARDS = [
  {
    href: '/app/command',
    title: 'Plan-Time Resolution',
    description:
      'Every target ID and optimistic concurrency version is resolved before preview and locked into a SHA-256 plan hash.',
    icon: Workflow,
    iconClass: 'text-indigo-400',
  },
  {
    href: '/app/approvals',
    title: 'Approval & RBAC Gates',
    description:
      'Single-tier organization RBAC with separation-of-duties enforcement on high-risk actions.',
    icon: Lock,
    iconClass: 'text-amber-400',
  },
  {
    href: '/app/executions',
    title: 'Verified Mutations',
    description:
      'Atomic step transactions paired with read-only post-commit database verification.',
    icon: CheckCircle2,
    iconClass: 'text-emerald-400',
  },
  {
    href: '/app/audit',
    title: 'Append-Only Audit Trail',
    description:
      'Immutable audit records capturing actor, action, correlation ID, and verification status.',
    icon: ShieldCheck,
    iconClass: 'text-sky-400',
  },
] as const;

export default function LandingPage() {
  const { isLoaded, isSignedIn, signOutSession } = useNexusAuth();

  return (
    <div className="min-h-screen bg-zinc-950 text-zinc-50">
      <header className="border-b border-zinc-800/80">
        <div className="mx-auto flex max-w-6xl items-center justify-between px-6 py-4">
          <Link href="/" className="flex items-center gap-2.5">
            <div className="flex h-8 w-8 items-center justify-center rounded-md bg-indigo-600 font-mono text-sm font-bold text-white">
              N
            </div>
            <span className="text-base font-semibold tracking-tight">NEXUS</span>
          </Link>
          <div className="flex items-center gap-3">
            {isLoaded && isSignedIn ? (
              <>
                <Link
                  href="/app/command"
                  className="inline-flex items-center gap-1.5 rounded-md bg-indigo-600 px-3.5 py-1.5 text-sm font-medium text-white hover:bg-indigo-500"
                >
                  Open Workspace
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
                <button
                  type="button"
                  onClick={() => void signOutSession()}
                  className="inline-flex items-center gap-1.5 rounded-md px-3 py-1.5 text-sm text-zinc-300 hover:bg-zinc-900 hover:text-zinc-50"
                >
                  <LogOut className="h-3.5 w-3.5" />
                  Sign out
                </button>
              </>
            ) : (
              <>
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
              </>
            )}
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
            <ProtectedLink
              href="/app/command"
              className="inline-flex items-center gap-2 rounded-md bg-indigo-600 px-5 py-2.5 text-sm font-medium text-white hover:bg-indigo-500"
            >
              <Terminal className="h-4 w-4" />
              Open Command Center
            </ProtectedLink>
            {isLoaded && isSignedIn ? (
              <ProtectedLink
                href="/app/dashboard"
                className="inline-flex items-center gap-2 rounded-md border border-zinc-700 bg-zinc-900 px-5 py-2.5 text-sm font-medium text-zinc-200 hover:bg-zinc-800"
              >
                Open Dashboard
              </ProtectedLink>
            ) : (
              <Link
                href="/sign-in"
                className="inline-flex items-center gap-2 rounded-md border border-zinc-700 bg-zinc-900 px-5 py-2.5 text-sm font-medium text-zinc-200 hover:bg-zinc-800"
              >
                Sign in to Workspace
              </Link>
            )}
          </div>
        </div>

        <section className="mt-20 grid gap-5 sm:grid-cols-2 lg:grid-cols-4">
          {FEATURE_CARDS.map((card) => {
            const Icon = card.icon;
            return (
              <ProtectedLink
                key={card.href}
                href={card.href}
                className="group rounded-lg border border-zinc-800 bg-zinc-900/50 p-5 transition-colors hover:border-indigo-500/50 hover:bg-zinc-900"
              >
                <Icon className={`mb-3 h-5 w-5 ${card.iconClass}`} />
                <h2 className="text-sm font-semibold text-zinc-100 group-hover:text-white">
                  {card.title}
                </h2>
                <p className="mt-1.5 text-xs leading-relaxed text-zinc-400">
                  {card.description}
                </p>
              </ProtectedLink>
            );
          })}
        </section>
      </main>
    </div>
  );
}
