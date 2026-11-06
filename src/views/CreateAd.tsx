'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { z } from 'zod';
import { toast } from 'sonner';
import { UploadCloud, MessageCircle } from 'lucide-react';
import { Button, Card, CardBody, Chip, Input, Select, SelectItem, Slider, Textarea } from '@heroui/react';
import { PageHeader, Panel } from '@/components/ui';
import { AUDIENCES, CALLS_TO_ACTION, CATEGORIES, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES } from '@/lib/constants';
import { naira, useStore } from '@/lib/store';
import type { Ad, AdInput } from '@/lib/types';

const schema = z.object({
  title: z.string().min(3, 'Give your ad a title'),
  description: z.string().min(10, 'Add at least 10 characters'),
  price: z.number().nonnegative('Enter a valid price'),
  budget: z.number().min(0, 'Enter a budget'),
  audience: z.array(z.string()).min(1, 'Pick at least one audience'),
});

type FormState = Omit<AdInput, 'media' | 'status'> & { status: Ad['status'] };

function emptyForm(): FormState {
  return {
    title: '',
    description: '',
    category: CATEGORIES[0],
    price: 0,
    status: 'pending',
    budget: 10000,
    audience: [],
    cta: CALLS_TO_ACTION[0],
    endsAt: new Date(Date.now() + 30 * 864e5).toISOString().slice(0, 10),
    advertiserName: '',
    contactPhone: '',
    whatsapp: '',
    websiteUrl: '',
    groupInviteUrl: '',
  };
}

export default function CreateAd() {
  const params = useParams<{ id?: string }>();
  const id = params?.id;
  const router = useRouter();
  const { ads, addAd, updateAd, loading, profile } = useStore();
  const existing = id ? ads.find((ad) => ad.id === id) : undefined;
  const [form, setForm] = useState<FormState>(emptyForm);
  const [initialized, setInitialized] = useState(!id);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [mediaType, setMediaType] = useState<'image' | 'video'>('image');

  useEffect(() => {
    if (!id) return;
    if (existing && !initialized) {
      setForm({
        title: existing.title,
        description: existing.description,
        category: existing.category,
        price: existing.price,
        status: existing.status,
        budget: existing.budget,
        audience: existing.audience,
        cta: existing.cta,
        endsAt: existing.endsAt ? existing.endsAt.slice(0, 10) : emptyForm().endsAt,
        advertiserName: existing.advertiserName,
        contactPhone: existing.contactPhone,
        whatsapp: existing.whatsapp,
        websiteUrl: existing.websiteUrl,
        groupInviteUrl: existing.groupInviteUrl,
      });
      setPreview(existing.mediaUrl || '');
      setMediaType(existing.mediaType);
      setInitialized(true);
    }
  }, [existing, id, initialized]);

  useEffect(() => {
    if (!id && profile) {
      setForm((current) => ({
        ...current,
        advertiserName: current.advertiserName || profile.business || profile.name,
        contactPhone: current.contactPhone || profile.phone,
        whatsapp: current.whatsapp || profile.whatsapp,
      }));
    }
  }, [id, profile]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setError('');
    if (errors[key]) {
      setErrors((current) => { const next = { ...current }; delete next[key]; return next; });
    }
  };

  const pickMedia = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    if (!selected) return;
    setMediaType(selected.type.startsWith('video/') ? 'video' : 'image');
    if (selected.type.startsWith('image/')) {
      if (!['image/jpeg', 'image/png', 'image/webp'].includes(selected.type)) { setError('Use a JPEG, PNG or WebP image.'); return; }
      if (selected.size > MAX_IMAGE_BYTES) { setError('Images must be smaller than 10 MB.'); return; }
    } else if (selected.type.startsWith('video/')) {
      if (!['video/mp4', 'video/quicktime', 'video/webm'].includes(selected.type)) { setError('Use an MP4, MOV or WebM video.'); return; }
      if (selected.size > MAX_VIDEO_BYTES) { setError('Videos must be smaller than 100 MB.'); return; }
    } else {
      setError('Choose an image or video file.');
      return;
    }
    setError('');
    setFile(selected);
    setPreview(URL.createObjectURL(selected));
  };

  const uploadMedia = async () => {
    if (!file) return undefined;
    const presign = await fetch('/api/uploads/presign', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify({ filename: file.name, contentType: file.type, size: file.size, namespace: 'ads' }),
    });
    const upload = (await presign.json()) as { uploadUrl?: string; key?: string; kind?: 'image' | 'video'; error?: string };
    if (!presign.ok || !upload.uploadUrl || !upload.key) throw new Error(upload.error || 'Could not prepare the media upload.');
    const put = await fetch(upload.uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': file.type },
      body: file,
    });
    if (!put.ok) throw new Error('Media upload failed. Check the R2 bucket CORS configuration.');
    return { key: upload.key, type: upload.kind === 'video' ? ('video' as const) : ('image' as const), mimeType: file.type, size: file.size };
  };

  const submit = async (status: 'draft' | 'pending') => {
    const parsed = schema.safeParse(form);
    if (status !== 'draft' && !parsed.success) {
      setErrors(Object.fromEntries(parsed.error.issues.map((issue) => [String(issue.path[0]), issue.message])));
      return;
    }
    setBusy(true);
    setError('');
    try {
      const media = await uploadMedia();
      const payload: AdInput = { ...form, media, status };
      const ad = existing ? await updateAd(existing.id, payload) : await addAd(payload);
      toast.success(existing ? 'Ad updated' : status === 'draft' ? 'Saved as draft' : 'Submitted for review');
      router.push(`/app/ads/${ad.id}`);
      router.refresh();
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Could not save the ad.';
      setError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  if (id && loading && !existing) {
    return <div className="py-20 text-center text-sm text-default-500">Loading advertisement…</div>;
  }
  if (id && !loading && !existing) {
    return <div className="py-20 text-center text-sm text-default-500">Advertisement not found.</div>;
  }
  if (id && !initialized) {
    return <div className="py-20 text-center text-sm text-default-500">Loading advertisement…</div>;
  }

  const previewSrc = preview || '/ad-placeholder.svg';
  return (
    <div className="relative isolate flex flex-col gap-6 [&>*:not(img)]:relative">
      <img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/cBmcsZfAP2tUCeJ7QZdEkb/img_H4MIKyVc9joyDi4e.jpg" alt="Character writing with a pen" className="character pointer-events-none absolute -top-4 right-0 -z-0 hidden h-[340px] w-auto opacity-95 md:block lg:h-[400px]" />
      <PageHeader eyebrow={existing ? 'Edit ad' : 'New ad'} title={existing ? 'Edit your ad' : 'Create an ad'} subtitle="Upload a short video or photo and choose who should see it." />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="flex flex-col gap-4">
          <Panel title="Media">
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-large border border-dashed border-default-300 bg-default-50 px-6 py-10 text-center transition-colors hover:border-primary">
              {preview ? (
                mediaType === 'video'
                  ? <video src={preview} muted playsInline controls className="mb-2 max-h-64 rounded-medium" />
                  : <img src={preview} alt="Selected advertisement media" className="mb-2 max-h-64 rounded-medium object-contain" />
              ) : <UploadCloud className="h-8 w-8 text-default-400" />}
              <p className="text-sm font-medium">{file?.name || (preview ? 'Replace media' : 'Click to upload a video or photo')}</p>
              <p className="text-xs text-default-500">MP4, MOV, JPG, PNG or WebP · image ≤ 10 MB, video ≤ 100 MB</p>
              <input type="file" accept="video/*,image/*" className="hidden" onChange={pickMedia} />
            </label>
          </Panel>
          <Panel title="Details">
            <div className="flex flex-col gap-5">
              <Input label="Ad title" labelPlacement="outside" placeholder="e.g. Pepper Sauce Combo" variant="bordered" value={form.title} onValueChange={(value) => set('title', value)} isInvalid={!!errors.title} errorMessage={errors.title} />
              <Textarea label="Description" labelPlacement="outside" placeholder="What makes it worth buying?" variant="bordered" value={form.description} onValueChange={(value) => set('description', value)} isInvalid={!!errors.description} errorMessage={errors.description} />
              <div className="grid gap-4 sm:grid-cols-3">
                <Input label="Price" labelPlacement="outside" type="number" placeholder="0" variant="bordered" startContent={<span className="text-sm text-default-400">₦</span>} value={form.price ? String(form.price) : ''} onValueChange={(value) => set('price', Number(value))} isInvalid={!!errors.price} errorMessage={errors.price} />
                <Select label="Category" labelPlacement="outside" variant="bordered" selectedKeys={[form.category]} onChange={(event) => event.target.value && set('category', event.target.value)}>{CATEGORIES.map((category) => <SelectItem key={category}>{category}</SelectItem>)}</Select>
                <Select label="Button" labelPlacement="outside" variant="bordered" selectedKeys={[form.cta]} onChange={(event) => event.target.value && set('cta', event.target.value)}>{CALLS_TO_ACTION.map((cta) => <SelectItem key={cta}>{cta}</SelectItem>)}</Select>
              </div>
              <div className="grid gap-4 sm:grid-cols-2">
                <Input label="End date" labelPlacement="outside" type="date" variant="bordered" value={form.endsAt?.slice(0, 10) || ''} onValueChange={(value) => set('endsAt', value)} />
                <Input label="Website URL" labelPlacement="outside" placeholder="https://…" variant="bordered" value={form.websiteUrl || ''} onValueChange={(value) => set('websiteUrl', value)} />
              </div>
            </div>
          </Panel>
          <Panel title="Advertiser contact">
            <div className="grid gap-4 sm:grid-cols-2">
              <Input label="Advertiser name" labelPlacement="outside" variant="bordered" value={form.advertiserName || ''} onValueChange={(value) => set('advertiserName', value)} />
              <Input label="Contact phone" labelPlacement="outside" variant="bordered" value={form.contactPhone || ''} onValueChange={(value) => set('contactPhone', value)} />
              <Input label="WhatsApp contact" labelPlacement="outside" variant="bordered" value={form.whatsapp || ''} onValueChange={(value) => set('whatsapp', value)} />
              <Input label="WhatsApp group invitation (optional)" labelPlacement="outside" placeholder="https://chat.whatsapp.com/…" variant="bordered" value={form.groupInviteUrl || ''} onValueChange={(value) => set('groupInviteUrl', value)} />
            </div>
          </Panel>
          <Panel title="Audience & budget">
            <p className="text-sm text-default-500">Who should see it?</p>
            <div className="mt-2 flex flex-wrap gap-2">{AUDIENCES.map((audience) => { const on = form.audience.includes(audience); return (
              <Chip key={audience} as="button" variant={on ? 'solid' : 'bordered'} color={on ? 'primary' : 'default'} onClick={() => set('audience', on ? form.audience.filter((value) => value !== audience) : [...form.audience, audience])}>{audience}</Chip>); })}</div>
            {errors.audience && <p className="mt-1 text-xs text-danger">{errors.audience}</p>}
            <Slider className="mt-6" label="Budget" minValue={2000} maxValue={50000} step={1000} value={form.budget} onChange={(value) => set('budget', value as number)} getValue={(value) => naira(value as number)} color="primary" size="sm" />
            <p className="mt-2 text-xs text-default-500">Campaign distribution is limited to consented recipients and approved groups.</p>
          </Panel>
          {error && <p className="rounded-medium border border-danger-200 bg-danger-50 px-3 py-2 text-sm text-danger-700">{error}</p>}
          <div className="flex flex-wrap gap-2">
            <Button color="primary" className="font-medium" isLoading={busy} onPress={() => void submit('pending')}>{existing ? 'Save changes' : 'Submit for review'}</Button>
            {!existing && <Button variant="bordered" className="font-medium" isDisabled={busy} onPress={() => void submit('draft')}>Save draft</Button>}
            <Button variant="light" onPress={() => router.back()}>Cancel</Button>
          </div>
        </div>
        <div className="lg:sticky lg:top-24 lg:h-fit">
          <p className="mb-3 text-sm font-medium text-default-500">WhatsApp preview</p>
          <Card shadow="sm" className="border border-default-200 bg-[#efeae2]">
            <CardBody className="p-3">
              <div className="rounded-medium rounded-tl-none bg-white p-2 shadow-sm">
                <div className="flex aspect-square items-end justify-center overflow-hidden rounded-small bg-gradient-to-b from-orange-50 to-default-100">
                  {preview ? (
                    mediaType === 'video' ? <video src={preview} muted playsInline className="h-full w-full object-cover" /> : <img src={preview} alt="" className="h-full w-full object-cover" />
                  ) : <img src={previewSrc} alt="" className="character h-[92%] w-auto" />}
                </div>
                <p className="mt-2 text-sm font-semibold text-zinc-900">{form.title || 'Your ad title'}</p>
                <p className="line-clamp-3 text-xs text-zinc-600">{form.description || 'Your description will appear here.'}</p>
                <p className="mt-1 text-sm font-semibold text-zinc-900">{naira(form.price || 0)}</p>
                <div className="mt-2 flex items-center justify-center gap-1.5 border-t border-zinc-100 pt-2 text-sm font-medium text-sky-600"><MessageCircle className="h-4 w-4" />{form.cta}</div>
              </div>
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
