'use client';

import { Button, Card } from '../../components/ui/primitives';

export default function AppSegmentError({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <div className="mx-auto max-w-lg py-12">
      <Card className="space-y-4 border-rose-500/30">
        <h2 className="text-base font-semibold text-rose-300">Workspace View Error</h2>
        <p className="text-xs text-zinc-400">
          {error.message || 'Failed to render this workspace view.'}
        </p>
        <Button onClick={reset}>Reload view</Button>
      </Card>
    </div>
  );
}
