'use client';

import { Button, Card } from '../components/ui/primitives';

export default function GlobalError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="flex min-h-screen items-center justify-center bg-zinc-950 p-6">
      <Card className="max-w-md space-y-4">
        <h2 className="text-base font-semibold text-rose-300">Application Error</h2>
        <p className="text-xs text-zinc-400">
          {error.message || 'An unexpected error occurred.'}
        </p>
        <Button onClick={reset}>Try again</Button>
      </Card>
    </div>
  );
}
