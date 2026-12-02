'use client';

import { AlertTriangle, Inbox, RefreshCw } from 'lucide-react';
import React from 'react';

export function Card({
  children,
  className = '',
}: {
  children: React.ReactNode;
  className?: string;
}) {
  return (
    <div
      className={`rounded-lg border border-zinc-800 bg-zinc-900/70 p-5 ${className}`}
    >
      {children}
    </div>
  );
}

export function Button({
  children,
  variant = 'primary',
  size = 'md',
  className = '',
  ...props
}: React.ButtonHTMLAttributes<HTMLButtonElement> & {
  variant?: 'primary' | 'secondary' | 'danger' | 'ghost';
  size?: 'sm' | 'md';
}) {
  const base =
    'inline-flex items-center justify-center gap-2 rounded-md font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-indigo-500 disabled:cursor-not-allowed disabled:opacity-50';
  const sizes = {
    sm: 'px-2.5 py-1.5 text-xs',
    md: 'px-3.5 py-2 text-sm',
  };
  const variants = {
    primary: 'bg-indigo-600 text-white hover:bg-indigo-500',
    secondary: 'border border-zinc-700 bg-zinc-800 text-zinc-100 hover:bg-zinc-700',
    danger: 'bg-rose-600/90 text-white hover:bg-rose-500',
    ghost: 'text-zinc-300 hover:bg-zinc-800 hover:text-zinc-100',
  };

  return (
    <button
      className={`${base} ${sizes[size]} ${variants[variant]} ${className}`}
      {...props}
    >
      {children}
    </button>
  );
}

export function StatusPill({ value }: { value: string }) {
  const normalized = value.toUpperCase();
  let tone = 'border-zinc-700 bg-zinc-800/80 text-zinc-300';

  if (
    ['COMPLETED', 'SUCCEEDED', 'VERIFIED', 'APPROVED', 'DONE', 'ACTIVE'].includes(normalized)
  ) {
    tone = 'border-emerald-500/30 bg-emerald-500/10 text-emerald-300';
  } else if (
    [
      'AWAITING_APPROVAL',
      'PENDING',
      'CLARIFICATION_REQUIRED',
      'PARTIALLY_COMPLETED',
      'AT_RISK',
      'HIGH',
      'IN_REVIEW',
    ].includes(normalized)
  ) {
    tone = 'border-amber-500/30 bg-amber-500/10 text-amber-300';
  } else if (
    [
      'FAILED',
      'VERIFICATION_FAILED',
      'REJECTED',
      'DENIED',
      'CANCELLED',
      'CRITICAL',
      'URGENT',
      'BLOCKED',
    ].includes(normalized)
  ) {
    tone = 'border-rose-500/30 bg-rose-500/10 text-rose-300';
  } else if (['RUNNING', 'READY', 'IN_PROGRESS', 'QUEUED'].includes(normalized)) {
    tone = 'border-indigo-500/30 bg-indigo-500/10 text-indigo-300';
  }

  return (
    <span
      className={`inline-flex items-center rounded border px-2 py-0.5 font-mono text-[11px] font-medium ${tone}`}
    >
      {value}
    </span>
  );
}

export function PageHeader({
  title,
  description,
  actions,
}: {
  title: string;
  description?: string;
  actions?: React.ReactNode;
}) {
  return (
    <div className="mb-6 flex flex-col gap-3 border-b border-zinc-800 pb-4 sm:flex-row sm:items-center sm:justify-between">
      <div>
        <h1 className="text-xl font-semibold tracking-tight text-zinc-50">{title}</h1>
        {description && <p className="mt-1 text-sm text-zinc-400">{description}</p>}
      </div>
      {actions && <div className="flex flex-wrap items-center gap-2">{actions}</div>}
    </div>
  );
}

export function LoadingSkeleton({ rows = 3 }: { rows?: number }) {
  return (
    <div className="space-y-3" aria-busy="true" aria-label="Loading">
      {Array.from({ length: rows }).map((_, i) => (
        <div
          key={i}
          className="h-14 w-full animate-pulse rounded-lg border border-zinc-800 bg-zinc-900/60"
        />
      ))}
    </div>
  );
}

export function EmptyState({
  title,
  description,
  action,
}: {
  title: string;
  description: string;
  action?: React.ReactNode;
}) {
  return (
    <div className="flex flex-col items-center justify-center rounded-lg border border-dashed border-zinc-800 bg-zinc-900/30 px-6 py-12 text-center">
      <Inbox className="mb-3 h-8 w-8 text-zinc-500" />
      <h3 className="text-sm font-medium text-zinc-200">{title}</h3>
      <p className="mt-1 max-w-md text-xs text-zinc-400">{description}</p>
      {action && <div className="mt-4">{action}</div>}
    </div>
  );
}

export function ErrorBanner({
  message,
  onRetry,
}: {
  message: string;
  onRetry?: () => void;
}) {
  return (
    <div
      role="alert"
      className="flex items-center justify-between gap-4 rounded-lg border border-rose-500/30 bg-rose-500/10 px-4 py-3 text-sm text-rose-200"
    >
      <div className="flex items-center gap-2.5">
        <AlertTriangle className="h-4 w-4 shrink-0 text-rose-400" />
        <span>{message}</span>
      </div>
      {onRetry && (
        <Button variant="secondary" size="sm" onClick={onRetry}>
          <RefreshCw className="h-3.5 w-3.5" />
          Retry
        </Button>
      )}
    </div>
  );
}
