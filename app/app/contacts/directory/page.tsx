import { redirect } from 'next/navigation';
import { isAdminEmail } from '@/lib/auth/admin';
import { getSessionUser } from '@/lib/auth/session';
import AdminContacts from '@/views/AdminContacts';

export const dynamic = 'force-dynamic';

/** The shared network directory stays with the platform owner. */
export default async function NetworkDirectoryPage() {
  const user = await getSessionUser();
  if (!user) redirect('/login');
  if (!isAdminEmail(user.email)) redirect('/app/contacts');
  return <AdminContacts />;
}
