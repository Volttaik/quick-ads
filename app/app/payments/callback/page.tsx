import { Suspense } from 'react';
import PaymentsCallback from '@/views/PaymentsCallback';

export const dynamic = 'force-dynamic';

export default function PaymentsCallbackPage() {
  return (
    <Suspense fallback={<div className="py-20 text-center text-sm text-default-500">Verifying payment…</div>}>
      <PaymentsCallback />
    </Suspense>
  );
}
