'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { UploadCloud, MessageCircle, Send } from 'lucide-react';
import { Button, Card, CardBody, Input, Textarea } from '@heroui/react';
import { PageHeader, Panel } from '@/components/ui';
import { useStore } from '@/lib/store';
import type { Ad, AdInput } from '@/lib/types';
import { normalizePhone } from '@/lib/validation/ads';

const optionalUrl = /^(https?:\/\/)?/[\w-]+\.[a-zA-Z]{2,}/;

function validateUrl(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (optionalUrl.test(trimmed)) return true;
  return false;
}

function emptyForm() {
  return {
    title: '',
    message: '',
    contactPhone: '',
    websiteUrl: '',
    instagramUrl: '',
    facebookUrl: '',
    otherSocialUrl: '',
  };
}

type FormState = typeof emptyForm extends () => infer T ? T : never;

export default function CreateAd() {
  const params = useParams<{ id?: string }>();
  const id = params?.id;
  const router = useRouter();
  const { ads, profile } = useStore();
  const existing = id ? ads.find((ad) => ad.id === id) : undefined;

  const [form, setForm] = useState<FormState>(emptyForm);
  const [initialized, setInitialized] = useState(!id);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [mediaType, setMediaType] = useState<'image'>('image');

  useEffect(() => {
    if (!id) return;
    if (existing && !initialized) {
      setForm({
        title: existing.title,
        message: existing.message,
        contactPhone: existing.contactPhone,
        websiteUrl: existing.websiteUrl,
        instagramUrl: existing.instagramUrl,
        facebookUrl: existing.facebookUrl,
        otherSocialUrl: existing.otherSocialUrl,
      });
      setPreview(existing.mediaUrl || '');
      setMediaType(existing.mediaType === 'video' ? 'video' : 'image');
      setInitialized(true);
    }
  }, [existing, id, initialized]);

  useEffect(() => {
    if (!id && profile && !form.contactPhone) {
      setForm((current) => ({ ...current, contactPhone: profile.phone }));
    }
  }, [id, profile, form.contactPhone]);

  const set = <K extends keyof FormState>(key: K, value: FormState[K]) => {
    setForm((current) => ({ ...current, [key]: value }));
    setServerError('');
    if (errors[key]) {
      setErrors((current) => {
        const next = { ...current };
        delete next[key];
        return next;
      });
    }
  };

  const pickMedia = (event: React.ChangeEvent<HTMLInputElement>) => {
    const selected = event.target.files?.[0];
    if (!selected) return;
    setMediaType('image');
    if (!['image/jpeg', 'image/png', 'image/webp'].includes(selected.type)) {
      setServerError('Use a JPEG, PNG or WebP image.');
      return;
    }
    if (selected.size > 10 * 1024 * 1024) {
      setServerError('Images must be smaller than 10 MB.');
      return;
    }
    setServerError('');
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
    const upload = (await presign.json()) as {
      uploadUrl?: string;
      key?: string;
      kind?: 'image' | 'video';
      error?: string;
    };
    if (!presign.ok || !upload.uploadUrl || !upload.key) {
      throw new Error(upload.error || 'Could not prepare the media upload.');
    }
    const put = await fetch(upload.uploadUrl, {
      method: 'PUT',
      headers: { 'content-type': file.type },
      body: file,
    });
    if (!put.ok) throw new Error('Media upload failed. Check the R2 bucket CORS configuration.');
    return { key: upload.key, type: 'image' as const, mimeType: file.type, size: file.size };
  };

  const validateForm = () => {
    const fields: Record<string, string> = {};
    if (form.title.trim().length < 3) fields.title = 'Give your advertisement a title';
    if (form.message.trim().length < 10) fields.message = 'Add at least 10 characters';
    if (!form.contactPhone.trim()) {
      fields.contactPhone = 'Enter the contact phone number';
    } else {
      const normalized = normalizePhone(form.contactPhone);
      if (!/^([1-9]\d{7,14})$/.test(normalized)) {
        fields.contactPhone = 'Enter a valid phone number, including the country code';
      }
    }
    if (form.websiteUrl && !validateUrl(form.websiteUrl)) {
      fields.websiteUrl = 'Enter a valid website URL';
    }
    if (form.instagramUrl && !validateUrl(form.instagramUrl)) {
      fields.instagramUrl = 'Enter a valid Instagram URL';
    }
    if (form.facebookUrl && !validateUrl(form.facebookUrl)) {
      fields.facebookUrl = 'Enter a valid Facebook URL';
    }
    if (form.otherSocialUrl && !validateUrl(form.otherSocialUrl)) {
      fields.otherSocialUrl = 'Enter a valid URL';
    }
    return fields;
  };

  const submit = async (saveAsDraft = false) => {
    const fields = validateForm();
    if (Object.keys(fields).length) {
      setErrors(fields);
      return;
    }
    setBusy(true);
    setServerError('');
    try {
      const media = await uploadMedia();
      const payload: AdInput = {
        ...form,
        media,
      };
      if (saveAsDraft) {
        const ad = await uploadDraft(payload);
        toast.success('Draft saved');
        router.push(`/app/ads/${ad.id}`);
        router.refresh();
      } else {
        const ad = await submitAd(payload);
        toast.success('Advertisement submitted');
        router.push(`/app/ads/${ad.id}`);
        router.refresh();
      }
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Could not save the advertisement.';
      setServerError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  const uploadDraft = async (input: AdInput): Promise<Ad> => {
    const response = await fetch('/api/ads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = (await response.json()) as { ad?: Ad; error?: string; fields?: Record<string, string> };
    if (!response.ok) {
      throw new Error(data.fields ? Object.values(data.fields)[0] || data.error || 'Request failed.' : data.error || 'Request failed.');
    }
    return data.ad!;
  };

  const submitAd = async (input: AdInput): Promise<Ad> => {
    const response = await fetch('/api/ads', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(input),
    });
    const data = (await response.json()) as { ad?: Ad; error?: string; fields?: Record<string, string> };
    if (!response.ok) {
      throw new Error(data.fields ? Object.values(data.fields)[0] || data.error || 'Request failed.' : data.error || 'Request failed.');
    }
    return data.ad!;
  };

  if (id && !initialized) {
    return <div className="py-20 text-center text-sm text-default-500">Loading advertisement…</div>;
  }
  if (id && initialized && !existing) {
    return <div className="py-20 text-center text-sm text-default-500">Advertisement not found.</div>;
  }

  const previewSrc = preview || '/ad-placeholder.svg';
  const canSubmit = form.title.trim().length >= 3 && form.message.trim().length >= 10 && form.contactPhone.trim().length > 0;

  return (
    <div className="relative isolate flex flex-col gap-6 [&>*:not(img)]:relative">
      <img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/cBmcsZfAP2tUCeJ7QZdEkb/img_H4MIKyVc9joyDi4e.jpg" alt="Character writing with a pen" className="character pointer-events-none absolute -top-4 right-0 -z-0 hidden h-[340px] w-auto opacity-95 md:block lg:h-[400px]" />
      <PageHeader eyebrow={existing ? 'Edit advertisement' : 'New submission'} title={existing ? 'Edit your advertisement' : 'Submit an advertisement'} subtitle="Upload your creative and contact details. Quick Ads reviews and distributes approved advertisements through its own WhatsApp service." />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="flex flex-col gap-4">
          <Panel title="Media">
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-large border border-dashed border-default-300 bg-default-50 px-6 py-10 text-center transition-colors hover:border-primary">
              {preview ? (
                <img src={preview} alt="Selected advertisement media" className="mb-2 max-h-64 rounded-medium object-contain" />
              ) : (
                <UploadCloud className="h-8 w-8 text-default-400" />
              )}
              <p className="text-sm font-medium">{file?.name || (preview ? 'Replace media' : 'Click to upload an image')}</p>
              <p className="text-xs text-default-500">Image · ≤ 10 MB</p>
              <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pickMedia} />
            </label>
          </Panel>
          <Panel title="Details">
            <div className="flex flex-col gap-5">
              <Input label="Advertisement title" labelPlacement="outside" placeholder="e.g. Pepper Sauce Combo" variant="bordered" value={form.title} onValueChange={(value) => set('title', value)} isInvalid={!!errors.title} errorMessage={errors.title} />
              <Textarea label="Advertisement message" labelPlacement="outside" placeholder="What makes it worth contacting you about?" variant="bordered" value={form.message} onValueChange={(value) => set('message', value)} isInvalid={!!errors.message} errorMessage={errors.message} />
              <Input label="Contact phone" labelPlacement="outside" variant="bordered" value={form.contactPhone || ''} onValueChange={(value) => set('contactPhone', value)} isInvalid={!!errors.contactPhone} errorMessage={errors.contactPhone} />
              <div className="flex flex-col gap-4 sm:grid sm:grid-cols-2">
                <Input label="Website URL (optional)" labelPlacement="outside" placeholder="https://…" variant="bordered" value={form.websiteUrl || ''} onValueChange={(value) => set('websiteUrl', value)} isInvalid={!!errors.websiteUrl} errorMessage={errors.websiteUrl} />
                <Input label="Instagram (optional)" labelPlacement="outside" placeholder="instagram.com/…" variant="bordered" value={form.instagramUrl || ''} onValueChange={(value) => set('instagramUrl', value)} isInvalid={!!errors.instagramUrl} errorMessage={errors.instagramUrl} />
                <Input label="Facebook (optional)" labelPlacement="outside" placeholder="facebook.com/…" variant="bordered" value={form.facebookUrl || ''} onValueChange={(value) => set('facebookUrl', value)} isInvalid={!!errors.facebookUrl} errorMessage={errors.facebookUrl} />
                <Input label="Other social link (optional)" labelPlacement="outside" placeholder="https://…" variant="bordered" value={form.otherSocialUrl || ''} onValueChange={(value) => set('otherSocialUrl', value)} isInvalid={!!errors.otherSocialUrl} errorMessage={errors.otherSocialUrl} />
              </div>
            </div>
          </Panel>
          <Panel title="What happens after you submit">
            <div className="flex items-start gap-3 text-sm text-default-600">
              <Send className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
              <p>Your advertisement enters the Quick Ads queue. The platform owner’s WhatsApp service distributes it to its authorized audience and records the result on this submission. You do not need a WhatsApp connection, recipient list or campaign.</p>
            </div>
          </Panel>
          {serverError && <p className="rounded-medium border border-danger-200 bg-danger-50 px-3 py-2 text-sm text-danger-700">{serverError}</p>}
          <div className="flex flex-wrap gap-2">
            <Button color="primary" className="font-medium" isLoading={busy} isDisabled={!canSubmit} onPress={() => void submit(false)}>{existing ? 'Save changes' : 'Submit advertisement'}</Button>
            {!existing && <Button variant="bordered" className="font-medium" isLoading={busy} onPress={() => void submit(true)}>Save draft</Button>}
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
                    <img src={preview} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <img src={previewSrc} alt="" className="character h-[92%] w-auto" />
                  )}
                </div>
                <p className="mt-2 text-sm font-semibold text-zinc-900">{form.title || 'Your ad title'}</p>
                <p className="line-clamp-3 text-xs text-zinc-600">{form.message || 'Your message will appear here.'}</p>
                <p className="mt-1 text-sm font-semibold text-zinc-900">{form.contactPhone || 'Contact phone'}</p>
                <div className="mt-2 flex items-center justify-center gap-1.5 border-t border-zinc-100 pt-2 text-sm font-medium text-sky-600"><MessageCircle className="h-4 w-4" />Contact on WhatsApp</div>
              </div>
            </CardBody>
          </Card>
        </div>
      </div>
    </div>
  );
}
