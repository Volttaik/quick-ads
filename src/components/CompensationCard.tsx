'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { CheckCircle2, Gift, AlertTriangle } from 'lucide-react';
import { Button } from '@heroui/react';
import { toast } from 'sonner';
import type { CompensationSummary } from '@/lib/types';

/**
 * Dashboard compensation area. The browser only displays the server's
 * decision; claiming goes through the protected compensation API, where
 * eligibility and the single-use rule are enforced.
 */
export default function CompensationCard() {
  const [summary, setSummary] = useState<CompensationSummary | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(async () => {
    try {
      const response = await fetch('/api/compensation', { cache: 'no-store', credentials: 'same-origin' });
      if (!response.ok) return;
      setSummary((await response.json()) as CompensationSummary);
    } catch {
      // Compensation status is supplementary; the dashboard still renders.
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const claim = async () => {
    setBusy(true);
    try {
      const response = await fetch('/api/compensation', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
      });
      const data = (await response.json().catch(() => ({}))) as { standing?: unknown; error?: string };
      if (!response.ok || !data.standing) throw new Error(data.error || 'Could not claim the free advertisement.');
      toast.success('Your Free Ad Standing has been claimed.');
      await load();
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not claim the free advertisement.');
    } finally {
      setBusy(false);
    }
  };

  if (!summary) return null;

  const available = summary.available;
  const redeemed = summary.redeemed;

  if (available) {
    return (
      <div className="flex flex-col gap-3 rounded-large border border-success-200 bg-success-50 px-4 py-4 sm:flex-row sm:items-center">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-success-600 shadow-sm"><Gift className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold text-success-800">Your complimentary placement is ready</p>
          <p className="text-sm text-success-700">
            One free advertisement ({available.packageName}, {available.targetReach}+ reach target over {available.durationDays} days) is available. It is used when you submit the replacement advertisement.
          </p>
        </div>
        <Button as={Link} href={`/app/create?standing=${available.id}`} color="success" size="sm" className="shrink-0 font-medium">
          Create free advertisement
        </Button>
      </div>
    );
  }

  if (summary.eligible) {
    return (
      <div className="flex flex-col gap-3 rounded-large border border-primary/30 bg-orange-50 px-4 py-4 sm:flex-row sm:items-center">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-primary shadow-sm"><Gift className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">A complimentary advertisement is available to you</p>
          <p className="text-sm text-default-600">
            {summary.message || 'Your previous advertisement was affected by our platform disruption. You are entitled to one complimentary advertisement placement.'}
          </p>
        </div>
        <Button color="primary" size="sm" className="shrink-0 font-medium" isLoading={busy} onPress={() => void claim()}>
          Claim Free Ad Standing
        </Button>
      </div>
    );
  }

  if (redeemed) {
    return (
      <div className="flex flex-col gap-3 rounded-large border border-default-200 bg-default-50 px-4 py-3 sm:flex-row sm:items-center">
        <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-background text-success-600"><CheckCircle2 className="h-5 w-5" /></span>
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium">Compensation redeemed</p>
          <p className="text-sm text-default-500">
            Your complimentary placement has been used for a replacement advertisement.
          </p>
        </div>
        {redeemed.replacementAdvertisementId && (
          <Button as={Link} href={`/app/ads/${redeemed.replacementAdvertisementId}`} size="sm" variant="bordered" className="shrink-0 bg-background">
            View advertisement
          </Button>
        )}
      </div>
    );
  }

  if (summary.reviewRequired) {
    return (
      <div className="flex items-start gap-3 rounded-large border border-warning-200 bg-warning-50 px-4 py-3 text-sm text-warning-800">
        <AlertTriangle className="mt-0.5 h-4 w-4 shrink-0" />
        <div>
          <p className="font-medium">Your affected purchase is being reviewed</p>
          <p>{summary.reviewNote || 'We found a purchase with an unclear payment record. Our team will review it before granting compensation.'}</p>
        </div>
      </div>
    );
  }

  return null;
}
