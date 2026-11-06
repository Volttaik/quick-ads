import { notFound } from 'next/navigation';
import Operator from '@/views/Operator';
import { operatorAllowed } from '@/lib/auth/operator';

export const dynamic = 'force-dynamic';

export const metadata = {
  title: 'Operator console — Quick Ads',
  robots: { index: false, follow: false },
};

export default async function OperatorPage() {
  if (!(await operatorAllowed())) notFound();
  return <Operator />;
}
