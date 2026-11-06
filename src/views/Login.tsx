'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { z } from 'zod';
import { toast } from 'sonner';
import { Button, Input } from '@heroui/react';
import { Mail, Lock } from 'lucide-react';
import AuthShell from '@/components/AuthShell';

const schema = z.object({ email: z.string().email('Enter a valid email'), password: z.string().min(1, 'Enter your password') });

export default function Login() {
  const router = useRouter();
  const [form, setForm] = useState({ email: '', password: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const update = (key: keyof typeof form, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError('');
    if (errors[key]) {
      const result = schema.shape[key].safeParse(value);
      if (result.success) setErrors((current) => { const next = { ...current }; delete next[key]; return next; });
    }
  };

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    const parsed = schema.safeParse(form);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
      return;
    }
    setBusy(true);
    try {
      const response = await fetch('/api/auth/login', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      const data = (await response.json()) as { error?: string; fields?: Record<string, string> };
      if (!response.ok) {
        setErrors(data.fields || {});
        throw new Error(data.error || 'Could not log in.');
      }
      toast.success('Welcome back');
      router.push('/app');
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not log in.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <AuthShell title="Welcome back" quote="Your ads have been busy while you were away."
      image={<img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/gqVuPkiPE5m3vGrrw182wC/img_W_W4VTxhJ3BOeaXS.jpg" alt="Character laughing at phone" />}>
      <h1 className="text-2xl font-semibold tracking-tight">Log in to Quick Ads</h1>
      <p className="mt-1 text-sm text-default-500">Manage your ads, distribution and Ad Service.</p>
      <form onSubmit={submit} className="mt-8 flex flex-col gap-4">
        <Input label="Email" labelPlacement="outside" placeholder="you@example.com" variant="bordered" startContent={<Mail className="h-4 w-4 text-default-400" />}
          value={form.email} onValueChange={(value) => update('email', value)} isInvalid={!!errors.email} errorMessage={errors.email} />
        <Input label="Password" labelPlacement="outside" placeholder="••••••••" type="password" variant="bordered" startContent={<Lock className="h-4 w-4 text-default-400" />}
          value={form.password} onValueChange={(value) => update('password', value)} isInvalid={!!errors.password} errorMessage={errors.password} />
        <div className="flex justify-end">
          <Link href="/forgot-password" className="text-sm text-primary">Forgot password?</Link>
        </div>
        {error && <p className="text-sm text-danger">{error}</p>}
        <Button type="submit" color="primary" isLoading={busy} className="mt-2 font-medium">Log in</Button>
      </form>
      <p className="mt-6 text-center text-sm text-default-500">New to Quick Ads? <Link href="/register" className="text-primary">Create an account</Link></p>
    </AuthShell>
  );
}
