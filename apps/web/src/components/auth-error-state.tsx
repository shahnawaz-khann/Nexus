'use client';

import { Button, Card, ErrorBanner } from './ui/primitives';

interface AuthErrorStateProps {
  title: string;
  message: string;
  onRetry: () => void;
  onSignOut: () => void;
}

export function AuthErrorState({
  title,
  message,
  onRetry,
  onSignOut,
}: AuthErrorStateProps) {
  return (
    <div className="mx-auto flex min-h-screen max-w-lg items-center justify-center p-6">
      <Card className="w-full space-y-4">
        <h1 className="text-base font-semibold text-zinc-100">{title}</h1>
        <ErrorBanner message={message} />
        <div className="flex flex-wrap gap-3">
          <Button type="button" onClick={onRetry}>
            Retry
          </Button>
          <Button type="button" variant="secondary" onClick={onSignOut}>
            Sign out
          </Button>
        </div>
      </Card>
    </div>
  );
}
