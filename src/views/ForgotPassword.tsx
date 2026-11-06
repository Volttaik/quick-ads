'use client';

import { useState } from 'react';
import Link from 'next/link';
import { Button, Input } from '@heroui/react';
import { Mail } from 'lucide-react';
import AuthShell from '@/components/AuthShell';

export default function ForgotPassword() {
  const [email, setEmail] = useState('');
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth/forgot-password', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ email }),
      });
      const data = (await response.json()) as { error?: string; message?: string; fields?: Record<string, string> };
      if (!response.ok) throw new Error(data.fields?.email || data.error || 'Could not send the reset email.');
      setMessage(data.message || 'If that account exists, a reset link has been sent.');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not send the reset email.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Password recovery" quote="Get back to your ads quickly and securely."
      image={<img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/oXQwQUNGULqF94AafQKkPy/img_c2YZu8icNwQdvwYJ.jpg" alt="Character signing in on a laptop" />}>
      <h1 className="text-2xl font-semibold tracking-tight">Reset your password</h1>
      <p className="mt-1 text-sm text-default-500">We’ll email you a secure link that expires in one hour.</p>
      {message ? (
        <div className="mt-8 rounded-medium border border-success-200 bg-success-50 p-4 text-sm text-success-700">{message}</div>
      ) : (
        <form onSubmit={submit} className="mt-8 flex flex-col gap-4">
          <Input label="Email" labelPlacement="outside" placeholder="you@example.com" variant="bordered" startContent={<Mail className="h-4 w-4 text-default-400" />}
            value={email} onValueChange={setEmail} isRequired />
          {error && <p className="text-sm text-danger">{error}</p>}
          <Button type="submit" color="primary" isLoading={busy} isDisabled={!email} className="mt-2 font-medium">Send reset link</Button>
        </form>
      )}
      <p className="mt-6 text-center text-sm text-default-500"><Link href="/login" className="text-primary">Back to log in</Link></p>
    </AuthShell>
  );
}
