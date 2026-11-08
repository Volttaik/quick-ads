'use client';

import { useEffect, useState } from 'react';
import { toast } from 'sonner';
import { Camera, MapPin, Phone, Mail } from 'lucide-react';
import { z } from 'zod';
import { Button, Card, CardBody, Input, Textarea } from '@heroui/react';
import { Panel } from '@/components/ui';
import { useStore } from '@/lib/store';
import type { Profile as ProfileType } from '@/lib/types';

const schema = z.object({
  name: z.string().min(2, 'Required'),
  business: z.string().min(2, 'Required'),
  whatsapp: z.string().min(10, 'Enter a valid number'),
  location: z.string().optional(),
  bio: z.string().max(500).optional(),
});

export default function Profile() {
  const { profile, updateProfile, ads, reviews } = useStore();
  const [form, setForm] = useState<ProfileType>(profile);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [saveBusy, setSaveBusy] = useState(false);
  const [uploading, setUploading] = useState(false);

  useEffect(() => setForm(profile), [profile]);

  const set = (key: keyof ProfileType, value: string) => {
    setForm((current) => ({ ...current, [key]: value }));
    if (errors[key]) setErrors((current) => { const next = { ...current }; delete next[key]; return next; });
  };

  const save = async () => {
    const parsed = schema.safeParse(form);
    if (!parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
      return;
    }
    setSaveBusy(true);
    try {
      await updateProfile({
        name: form.name,
        business: form.business,
        phone: form.phone,
        whatsapp: form.whatsapp,
        location: form.location,
        bio: form.bio,
      });
      toast.success('Profile saved');
    } catch (error) {
      toast.error(error instanceof Error ? error.message : 'Could not save your profile.');
    } finally {
      setSaveBusy(false);
    }
  };

  const uploadAvatar = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type)) { toast.error('Use a JPEG, PNG or WebP image.'); return; }
    if (file.size > 10 * 1024 * 1024) { toast.error('Profile photos must be smaller than 10 MB.'); return; }
    setUploading(true);
    try {
      const presign = await fetch('/api/uploads/presign', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ filename: file.name, contentType: file.type, size: file.size, namespace: 'avatars' }),
      });
      const upload = (await presign.json()) as { uploadUrl?: string; key?: string; publicUrl?: string; error?: string };
      if (!presign.ok || !upload.uploadUrl || !upload.key) throw new Error(upload.error || 'Could not prepare the upload.');
      const put = await fetch(upload.uploadUrl, { method: 'PUT', headers: { 'content-type': file.type }, body: file });
      if (!put.ok) throw new Error('Upload failed. Check the R2 bucket CORS rules.');

      // Show the uploaded object while the database write completes, but do not
      // report success yet: the avatar only exists in component state until the
      // profile PATCH stores its key.
      setForm((current) => ({ ...current, avatar: upload.publicUrl || current.avatar }));
      await updateProfile({
        name: profile.name,
        business: profile.business,
        phone: profile.phone,
        whatsapp: profile.whatsapp,
        location: profile.location,
        bio: profile.bio,
        avatarKey: upload.key,
      });
      toast.success('Profile photo saved.');
    } catch (error) {
      // Revert the temporary preview so a failed database write cannot look
      // like a persisted avatar.
      setForm((current) => ({ ...current, avatar: profile.avatar }));
      toast.error(error instanceof Error ? error.message : 'Could not save the photo.');
    } finally {
      setUploading(false);
      input.value = '';
    }
  };

  const field = (key: keyof ProfileType, label: string, type = 'text') => (
    <Input label={label} labelPlacement="outside" type={type} placeholder=" " variant="bordered" value={form[key] as string} onValueChange={(value) => set(key, value)} isInvalid={!!errors[key]} errorMessage={errors[key]} />
  );

  return (
    <div className="flex flex-col gap-6">
      <Card shadow="sm" className="relative isolate overflow-hidden border border-default-200">
        {/* Banner and avatar are separate stacking layers on purpose: the banner
            stays at the back (z-0) and the photo sits above it (z-20), so the
            photo is never covered when the two overlap. */}
        <div className="relative z-0 h-44 overflow-hidden sm:h-56">
          <div className="absolute inset-0 bg-gradient-to-r from-orange-100 via-orange-50 to-white dark:from-orange-950/40 dark:via-orange-950/20 dark:to-transparent" />
          {/* Keeps its aspect ratio, anchored to the floor so the head is never
              cropped, and stays clear of the photo on narrow screens. */}
          <img
            src="https://images.fillout.com/917623/v8v5aazidi/generated-images/u5QtZVY3sGffBcnFG3LWLa/img_U9JzLwVR9t3BF0fd.jpg"
            alt=""
            onError={(event) => {
              event.currentTarget.style.display = 'none';
            }}
            className="character pointer-events-none absolute bottom-0 right-3 z-0 h-full max-w-[55%] object-contain object-right-bottom sm:right-8 sm:max-w-[48%]"
          />
        </div>
        {/* A plain div, not CardBody: HeroUI's body sets overflow, which clips the
            photo where it intentionally rises into the banner. */}
        <div className="relative z-10 flex flex-col gap-4 px-5 pb-6 sm:px-6 md:flex-row md:items-end md:gap-6">
          <label className="relative z-20 -mt-16 block w-fit shrink-0 cursor-pointer sm:-mt-[4.5rem]">
            <span className="block h-28 w-28 overflow-hidden rounded-large border-4 border-background bg-orange-50 shadow-sm sm:h-32 sm:w-32">
              {form.avatar ? (
                <img src={form.avatar} alt={form.name} className="h-full w-full object-cover object-top" />
              ) : (
                <span className="grid h-full w-full place-items-center bg-orange-50 text-2xl font-semibold text-orange-300">
                  {(form.name || '?').slice(0, 1).toUpperCase()}
                </span>
              )}
            </span>
            <span className="absolute bottom-1 right-1 grid h-7 w-7 place-items-center rounded-medium bg-primary text-white">{uploading ? <span className="h-3.5 w-3.5 animate-spin rounded-full border-2 border-white/40 border-t-white" /> : <Camera className="h-3.5 w-3.5" />}</span>
            <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" disabled={uploading} onChange={(event) => void uploadAvatar(event)} />
          </label>
          <div className="min-w-0 flex-1"><h1 className="text-2xl font-semibold tracking-tight">{profile.name}</h1><p className="text-sm text-default-500">{profile.business}</p>
            <div className="mt-2 flex flex-wrap gap-4 text-xs text-default-500"><span className="flex items-center gap-1"><MapPin className="h-3.5 w-3.5" />{profile.location || 'No location'}</span><span className="flex items-center gap-1"><Phone className="h-3.5 w-3.5" />{profile.whatsapp || 'No number'}</span><span className="flex items-center gap-1"><Mail className="h-3.5 w-3.5" />{profile.email}</span></div></div>
          <div className="flex gap-8">{[ads.length, ads.filter((ad) => ad.status === 'published').length, reviews.length].map((value, index) => <div key={index}><p className="text-xl font-semibold">{value}</p><p className="text-xs text-default-500">{['Ads', 'Live', 'Reviews'][index]}</p></div>)}</div>
        </div>
      </Card>
      <Panel title="Profile details">
        <div className="grid gap-5 md:grid-cols-2">{field('name', 'Full name')}{field('business', 'Business name')}{field('email', 'Email')}{field('whatsapp', 'Phone number')}{field('phone', 'Phone')}{field('location', 'Location')}</div>
        <Textarea className="mt-5" label="Bio" labelPlacement="outside" variant="bordered" value={form.bio} onValueChange={(value) => set('bio', value)} maxLength={500} />
        <p className="mt-1 text-xs text-default-400">Email addresses are tied to your login and cannot be changed here.</p>
        <div className="mt-6 flex gap-2"><Button color="primary" className="font-medium" isLoading={saveBusy} onPress={() => void save()}>Save changes</Button><Button variant="light" onPress={() => { setForm(profile); setErrors({}); }}>Reset</Button></div>
      </Panel>
    </div>
  );
}
