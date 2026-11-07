'use client';

import { useEffect } from 'react';
import Link from 'next/link';
import { AlertTriangle } from 'lucide-react';
import { Button } from '@heroui/react';

/**
 * Error boundary for the My Ads segment only. A failure here (or in an ad
 * detail view) leaves the shared dashboard layout and all other pages intact.
 */
export default function MyAdsError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error('[quick-ads] my ads route error', error);
  }, [error]);

  return (
    <div role="alert" className="flex flex-col items-center gap-4 rounded-large border border-default-200 bg-background px-6 py-16 text-center shadow-sm">
      <span className="grid h-12 w-12 place-items-center rounded-full bg-danger-50 text-danger-600">
        <AlertTriangle className="h-6 w-6" />
      </span>
      <div className="max-w-md">
        <h1 className="text-xl font-semibold tracking-tight">Your advertisements could not be displayed</h1>
        <p className="mt-2 text-sm text-default-500">
          {error instanceof Error && error.message
            ? error.message
            : 'Something went wrong while loading this page. Your other pages are unaffected.'}
        </p>
      </div>
      <div className="flex flex-wrap items-center justify-center gap-2">
        <Button color="primary" size="sm" className="font-medium" onPress={() => retry()}>Try again</Button>
        <Button as={Link} href="/app" size="sm" variant="bordered" className="bg-background font-medium">Back to dashboard</Button>
      </div>
    </div>
  );
}
