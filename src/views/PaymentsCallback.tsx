'use client';

import { useCallback, useEffect, useState } from 'react';
import Link from 'next/link';
import { useSearchParams } from 'next/navigation';
import { CheckCircle2, AlertTriangle, Clock, CreditCard, Smartphone } from 'lucide-react';
import { Button, Card, CardBody, Chip } from '@heroui/react';
import { PageHeader, Panel } from '@/components/ui';
import { displayPhone } from '@/lib/sms/phone';
import { useStore } from '@/lib/store';

type Verification = {
  status: 'successful' | 'pending' | 'failed' | 'abandoned';
  reference: string;
  advertisementId: string;
  message?: string;
  duplicate?: boolean;
};

export default function PaymentsCallback() {
  const params = useSearchParams();
  const reference = params.get('reference') || params.get('trxref') || '';
  const { profile } = useStore();
  const [state, setState] = useState<'verifying' | 'done' | 'error'>('verifying');
  const [result, setResult] = useState<Verification | null>(null);
  const [message, setMessage] = useState('');

  const verify = useCallback(async () => {
    if (!reference) {
      setState('error');
      setMessage('This payment link has no transaction reference.');
      return;
    }
    setState('verifying');
    setMessage('');
    try {
      const response = await fetch('/api/payments/verify', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        credentials: 'same-origin',
        cache: 'no-store',
        body: JSON.stringify({ reference }),
      });
      const data = (await response.json().catch(() => ({}))) as {
        payment?: Verification;
        error?: string;
      };
      if (!response.ok || !data.payment) {
        throw new Error(data.error || 'Could not verify the payment.');
      }
      setResult(data.payment);
      setState('done');
    } catch (error) {
      setState('error');
      setMessage(error instanceof Error ? error.message : 'Could not verify the payment.');
    }
  }, [reference]);

  useEffect(() => {
    void verify();
  }, [verify]);

  const successful = result?.status === 'successful';
  const pending = result?.status === 'pending';

  return (
    <div className="mx-auto flex max-w-xl flex-col gap-6">
      <PageHeader eyebrow="Payment" title="Campaign payment" subtitle="Quick Ads verifies every payment with Paystack before distribution begins." />
      <Card shadow="sm" className="border border-default-200">
        <CardBody className="gap-4 p-6">
          {state === 'verifying' && (
            <div className="flex items-center gap-3 text-sm text-default-600">
              <Clock className="h-5 w-5 animate-pulse text-primary" />
              Verifying your payment with Paystack…
            </div>
          )}

          {state === 'error' && (
            <div className="flex flex-col gap-3">
              <div className="flex items-center gap-2 text-sm font-medium text-danger-600"><AlertTriangle className="h-5 w-5" />We could not verify this payment</div>
              <p className="text-sm text-default-500">{message}</p>
              <p className="text-xs text-default-500">If you were charged, the Paystack webhook will still confirm the payment automatically. You can also try again.</p>
            </div>
          )}

          {state === 'done' && result && (
            <div className="flex flex-col gap-3">
              <div className="flex flex-wrap items-center gap-3">
                {successful ? <CheckCircle2 className="h-6 w-6 text-success" /> : pending ? <Clock className="h-6 w-6 text-warning" /> : <AlertTriangle className="h-6 w-6 text-danger" />}
                <p className="text-lg font-semibold">
                  {successful ? 'Payment confirmed' : pending ? 'Payment is still pending' : 'Payment was not completed'}
                </p>
                <Chip size="sm" variant="flat" color={successful ? 'success' : pending ? 'warning' : 'danger'} className="capitalize">{result.status}</Chip>
              </div>
              <p className="text-sm text-default-500">
                {successful
                  ? result.duplicate
                    ? 'A second payment was received, but this campaign was already paid for. No duplicate advertisement or campaign was created.'
                    : 'Your campaign is queued for distribution. You can follow its progress on the advertisement page.'
                  : pending
                    ? 'Paystack has not confirmed this transaction yet. The webhook will update the campaign automatically once it does.'
                    : result.message || 'The payment was not successful. You can retry from the advertisement page without creating a duplicate campaign.'}
              </p>
              {successful && (
                <p className="flex items-start gap-1.5 rounded-medium bg-default-50 px-3 py-2 text-xs text-default-600 dark:bg-default-100/40">
                  <Smartphone className="mt-0.5 h-3.5 w-3.5 shrink-0 text-primary" />
                  <span>
                    The first copy is on its way to{' '}
                    {profile.phone ? displayPhone(profile.phone) : 'your registered number'} — it is complimentary and is never counted against your package.
                  </span>
                </p>
              )}
              <p className="break-all font-mono text-xs text-default-400">Reference: {result.reference}</p>
            </div>
          )}

          <div className="flex flex-wrap gap-2 pt-2">
            {result?.advertisementId && (
              <Button as={Link} href={`/app/ads/${result.advertisementId}`} color="primary" size="sm" className="font-medium">View campaign</Button>
            )}
            {!successful && (
              <Button size="sm" variant="bordered" startContent={<CreditCard className="h-4 w-4" />} isLoading={state === 'verifying'} onPress={() => void verify()}>
                Check again
              </Button>
            )}
            <Button as={Link} href="/app/ads" size="sm" variant="light">My advertisements</Button>
          </div>
        </CardBody>
      </Card>
      <Panel title="What happens next">
        <p className="text-sm text-default-500">
          A successful payment marks the order as paid and adds the advertisement to the distribution queue once. Delivery is automated and reported honestly: reach is measured from unique recipients actually messaged, and delivery only from confirmed delivery reports.
        </p>
      </Panel>
    </div>
  );
}
