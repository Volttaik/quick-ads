import { redirect } from 'next/navigation';
import { isAdminEmail } from '@/lib/auth/admin';
import { getSessionUser } from '@/lib/auth/session';
import Contacts from '@/views/Contacts';

export const dynamic = 'force-dynamic';

export default async function ContactsPage() {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  if (!isAdminEmail(user.email)) redirect('/app');
  return <Contacts />;
}
