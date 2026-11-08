import { redirect } from 'next/navigation';
import { getSessionUser } from '@/lib/auth/session';
import Contacts from '@/views/Contacts';

export const dynamic = 'force-dynamic';

/** Every advertiser has their own private contacts page. */
export default async function ContactsPage() {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  return <Contacts />;
}
