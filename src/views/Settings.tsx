'use client';

import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Button, Input, Modal, ModalBody, ModalContent, ModalFooter, ModalHeader, Switch } from '@heroui/react';
import { PageHeader, Panel } from '@/components/ui';
import { useStore } from '@/lib/store';
import type { UserPreferences } from '@/lib/types';

const prefs: { key: keyof UserPreferences; title: string; description: string }[] = [
  { key: 'viewMilestones', title: 'View milestones', description: 'When an ad passes a meaningful view milestone' },
  { key: 'newReviews', title: 'New reviews', description: 'When a buyer reviews one of your ads' },
  { key: 'lowBalance', title: 'Budget alerts', description: 'When an ad approaches its configured budget' },
  { key: 'weeklySummary', title: 'Weekly email summary', description: 'A distribution recap every Monday' },
  { key: 'autoPause', title: 'Auto-pause at zero balance', description: 'Stop ads instead of exceeding available funds' },
];

export default function SettingsPage() {
  const { preferences, profile, logout, openOnboarding } = useStore();
  const router = useRouter();
  const [values, setValues] = useState<UserPreferences | null>(preferences);
  const [dark, setDark] = useState(false);
  const [confirm, setConfirm] = useState(false);
  const [password, setPassword] = useState('');
  const [deleting, setDeleting] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => setValues(preferences), [preferences]);
  useEffect(() => setDark(document.documentElement.classList.contains('dark')), []);

  const toggle = async (key: keyof UserPreferences, value: boolean) => {
    if (!values) return;
    const previous = values;
    setValues({ ...values, [key]: value });
    try {
      const response = await fetch('/api/settings', {
        method: 'PATCH',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ [key]: value }),
      });
      const data = (await response.json()) as { preferences?: UserPreferences; error?: string };
      if (!response.ok || !data.preferences) throw new Error(data.error || 'Could not save that preference.');
      setValues(data.preferences);
    } catch (caught) {
      setValues(previous);
      toast.error(caught instanceof Error ? caught.message : 'Could not save that preference.');
    }
  };

  const setTheme = (value: boolean) => {
    setDark(value);
    document.documentElement.classList.toggle('dark', value);
    localStorage.setItem('qa-theme', value ? 'dark' : 'light');
  };

  const removeAccount = async () => {
    setError('');
    setDeleting(true);
    try {
      const response = await fetch('/api/account', {
        method: 'DELETE',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = (await response.json()) as { error?: string };
      if (!response.ok) throw new Error(data.error || 'Could not delete the account.');
      toast.success('Account deleted');
      await logout();
      router.push('/');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : 'Could not delete the account.');
    } finally {
      setDeleting(false);
    }
  };

  return (
    <div className="flex flex-col gap-6">
      <PageHeader eyebrow="Settings" title="Preferences" subtitle="Notifications, appearance and account."
        image={<img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/oXQwQUNGULqF94AafQKkPy/img_c2YZu8icNwQdvwYJ.jpg" alt="Character with laptop" />} />
      <Panel title="Notifications">
        <div className="flex flex-col divide-y divide-default-100">
          {prefs.map((preference) => (
            <div key={preference.key} className="flex items-center justify-between gap-4 py-4 first:pt-0 last:pb-0">
              <div><p className="text-sm font-medium">{preference.title}</p><p className="text-sm text-default-500">{preference.description}</p></div>
              <Switch size="sm" isSelected={values?.[preference.key] ?? false} onValueChange={(value) => void toggle(preference.key, value)} aria-label={preference.title} />
            </div>
          ))}
        </div>
      </Panel>
      <Panel title="Appearance">
        <div className="flex items-center justify-between"><div><p className="text-sm font-medium">Dark mode</p><p className="text-sm text-default-500">Use a dark theme across the app</p></div>
          <Switch size="sm" isSelected={dark} onValueChange={setTheme} aria-label="Dark mode" /></div>
      </Panel>
      <Panel title="Getting started">
        <div className="flex flex-wrap items-center justify-between gap-3">
          <div>
            <p className="text-sm font-medium">Quick Ads tour</p>
            <p className="text-sm text-default-500">Walk through creating an advertisement, choosing a package and sharing its public page.</p>
          </div>
          <Button size="sm" variant="bordered" className="bg-background font-medium" onPress={openOnboarding}>
            Show the tour
          </Button>
        </div>
      </Panel>
      <Panel title="Account" className="border-danger-200">
        <div className="flex flex-wrap items-center justify-between gap-3"><div><p className="text-sm font-medium">Delete account</p><p className="text-sm text-default-500">Permanently removes your advertisements, submission records and account. This cannot be undone.</p></div>
          <Button color="danger" variant="flat" size="sm" onPress={() => setConfirm(true)}>Delete account</Button></div>
      </Panel>
      <Modal isOpen={confirm} onOpenChange={(open) => { setConfirm(open); if (!open) { setPassword(''); setError(''); } }} size="sm">
        <ModalContent>{(close) => <>
          <ModalHeader>Delete your account?</ModalHeader>
          <ModalBody className="gap-3">
            <p className="text-sm text-default-500">All advertisements and distribution records for <strong>{profile.email}</strong> will be deleted.</p>
            <Input label="Confirm your password" labelPlacement="outside" type="password" variant="bordered" value={password} onValueChange={setPassword} />
            {error && <p className="text-sm text-danger">{error}</p>}
          </ModalBody>
          <ModalFooter><Button variant="light" onPress={close}>Cancel</Button><Button color="danger" isLoading={deleting} isDisabled={!password} onPress={() => void removeAccount()}>Delete account</Button></ModalFooter>
        </>}</ModalContent>
      </Modal>
    </div>
  );
}
