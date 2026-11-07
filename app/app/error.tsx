'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@heroui/react';

/**
 * Dashboard-level error boundary. A render or data error in a single view is
 * contained here instead of unmounting the whole client root, which would
 * leave every subsequent navigation blank until the browser was reloaded.
 * `retry()` re-renders this segment and its children; navigation stays intact.
 */
export default function DashboardError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error('[quick-ads] dashboard route error', error);
  }, [error]);

  const message = error instanceof Error ? error.message : '';

  return (
    <div className="flex flex-col items-center gap-4 rounded-large border border-default-200 bg-background px-6 py-16 text-center">
      <span className="grid h-12 w-12 place-items-center rounded-full bg-danger-50 text-danger-600">
        <AlertTriangle className="h-6 w-6" />
      </span>
      <div className="max-w-md">
        <h1 className="text-xl font-semibold tracking-tight">This page could not be displayed</h1>
        <p className="mt-2 text-sm text-default-500">
          {message || 'Something went wrong while loading this page. Your other pages are unaffected.'}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button color="primary" size="sm" className="font-medium" onPress={() => retry()}>
          Try again
        </Button>
        <Button as={Link} href="/app" size="sm" variant="bordered" className="bg-background font-medium">
          Back to dashboard
        </Button>
      </div>
    </div>
  );
}
