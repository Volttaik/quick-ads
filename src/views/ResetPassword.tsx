'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter, useSearchParams } from 'next/navigation';
import { Button, Input } from '@heroui/react';
import { Lock } from 'lucide-react';
import { toast } from 'sonner';
import AuthShell from '@/components/AuthShell';

export default function ResetPassword() {
  const token = useSearchParams().get('token') || '';
  const router = useRouter();
  const [password, setPassword] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setError('');
    if (password.length < 8) { setError('Use at least 8 characters.'); return; }
    if (password !== confirm) { setError('Passwords do not match.'); return; }
    setBusy(true);
    try {
      const response = await fetch('/api/auth/reset-password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ token, password }),
      });
      const data = (await response.json()) as { error?: string; fields?: Record<string, string> };
      if (!response.ok) throw new Error(Object.values(data.fields || {})[0] || data.error || 'Could not reset your password.');
      toast.success('Password updated. Log in with your new password.');
      router.push('/login');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not reset your password.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Choose a new password" quote="Your reset link is single-use and expires after one hour."
      image={<img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/gqVuPkiPE5m3vGrrw182wC/img_W_W4VTxhJ3BOeaXS.jpg" alt="Character laughing at phone" />}>
      <h1 className="text-2xl font-semibold tracking-tight">Set a new password</h1>
      <p className="mt-1 text-sm text-default-500">All existing sessions will be signed out.</p>
      {!token ? (
        <div className="mt-8 rounded-medium border border-danger-200 bg-danger-50 p-4 text-sm text-danger-700">This reset link is missing its token. Request a new link.</div>
      ) : (
        <form onSubmit={submit} className="mt-8 flex flex-col gap-4">
          <Input label="New password" labelPlacement="outside" type="password" variant="bordered" startContent={<Lock className="h-4 w-4 text-default-400" />} value={password} onValueChange={setPassword} />
          <Input label="Confirm password" labelPlacement="outside" type="password" variant="bordered" startContent={<Lock className="h-4 w-4 text-default-400" />} value={confirm} onValueChange={setConfirm} />
          {error && <p className="text-sm text-danger">{error}</p>}
          <Button type="submit" color="primary" isLoading={busy} className="mt-2 font-medium">Update password</Button>
        </form>
      )}
      <p className="mt-6 text-center text-sm text-default-500"><Link href="/forgot-password" className="text-primary">Request a new link</Link></p>
    </AuthShell>
  );
}
