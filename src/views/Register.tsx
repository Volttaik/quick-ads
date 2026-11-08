'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { z } from 'zod';
import { toast } from 'sonner';
import { Button, Input, Checkbox } from '@heroui/react';
import AuthShell from '@/components/AuthShell';

const schema = z.object({
  name: z.string().min(2, 'Enter your name'),
  business: z.string().min(2, 'Enter your business name'),
  email: z.string().email('Enter a valid email'),
  whatsapp: z.string().min(10, 'Enter your phone number'),
  password: z.string().min(8, 'At least 8 characters'),
  terms: z.literal(true, { errorMap: () => ({ message: 'Please accept the terms' }) }),
});
type Form = { name: string; business: string; email: string; whatsapp: string; password: string; terms: boolean };

export default function Register() {
  const router = useRouter();
  const [form, setForm] = useState<Form>({ name: '', business: '', email: '', whatsapp: '', password: '', terms: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const update = (key: keyof Form, value: string | boolean) => {
    setForm((current) => ({ ...current, [key]: value }) as Form);
    setError('');
    if (errors[key]) {
      const field = schema.shape[key as keyof typeof schema.shape];
      if (field?.safeParse(value).success) setErrors((current) => { const next = { ...current }; delete next[key]; return next; });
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
      const response = await fetch('/api/auth/register', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify(parsed.data),
      });
      const data = (await response.json()) as { error?: string; fields?: Record<string, string> };
      if (!response.ok) {
        setErrors(data.fields || {});
        throw new Error(data.error || 'Could not create your account.');
      }
      toast.success('Account created');
      router.push('/app');
      router.refresh();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not create your account.');
    } finally {
      setBusy(false);
    }
  };

  const field = (key: keyof Omit<Form, 'terms'>, label: string, placeholder: string, type = 'text') => (
    <Input label={label} labelPlacement="outside" placeholder={placeholder} type={type} variant="bordered" value={form[key]}
      onValueChange={(value) => update(key, value)} isInvalid={!!errors[key]} errorMessage={errors[key]} />
  );

  return (
    <AuthShell title="Join 12,000+ sellers" quote="Put your products in front of buyers across Nigeria through telecommunications services — in minutes."
      image={<img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/oXQwQUNGULqF94AafQKkPy/img_c2YZu8icNwQdvwYJ.jpg" alt="Character signing up on a laptop" />}>
      <h1 className="text-2xl font-semibold tracking-tight">Create your account</h1>
      <p className="mt-1 text-sm text-default-500">Free to join. Pay only when your ads run.</p>
      <form onSubmit={submit} className="mt-8 flex flex-col gap-4">
        <div className="grid grid-cols-2 gap-3">{field('name', 'Full name', 'Ada Okafor')}{field('business', 'Business', 'Ada’s Kitchen')}</div>
        {field('email', 'Email', 'you@example.com')}
        {field('whatsapp', 'Phone number', '+234 800 000 0000')}
        {field('password', 'Password', 'At least 8 characters', 'password')}
        <div>
          <Checkbox size="sm" isSelected={form.terms} onValueChange={(value) => update('terms', value)} isInvalid={!!errors.terms}>I agree to the terms and ad policy</Checkbox>
          {errors.terms && <p className="mt-1 text-xs text-danger">{errors.terms}</p>}
        </div>
        {error && <p className="text-sm text-danger">{error}</p>}
        <Button type="submit" color="primary" isLoading={busy} className="mt-2 font-medium">Create account</Button>
      </form>
      <p className="mt-6 text-center text-sm text-default-500">Already have an account? <Link href="/login" className="text-primary">Log in</Link></p>
    </AuthShell>
  );
}
