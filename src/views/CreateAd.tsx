'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import { Check, CreditCard, UploadCloud, MessageSquare, Smartphone, Globe, Phone, Gift } from 'lucide-react';
import { Button, Card, CardBody, Input, Select, SelectItem, Textarea } from '@heroui/react';
import { PageHeader, Panel } from '@/components/ui';
import QuickAdsBanner from '@/components/QuickAdsBanner';
import { PackageArt } from '@/components/PackageArt';
import { DISCOVERY_CATEGORIES } from '@/lib/constants';
import { useStore } from '@/lib/store';
import { PACKAGES, formatNaira, type PackageCode } from '@/lib/packages';
import type { AdInput } from '@/lib/types';
import { normalizePhone } from '@/lib/validation/ads';

const optionalUrl = /^(https?:\/\/)?[\w-]+(\.[\w-]+)*\.[a-zA-Z]{2,}/;

function validateUrl(value: string) {
  const trimmed = value.trim();
  if (!trimmed) return true;
  if (/^https?:\/\//i.test(trimmed)) return true;
  if (optionalUrl.test(trimmed)) return true;
  return false;
}

function emptyForm() {
  return {
    businessName: '',
    title: '',
    message: '',
    category: 'General Products & Services',
    contactPhone: '',
    websiteUrl: '',
    instagramUrl: '',
    facebookUrl: '',
    otherSocialUrl: '',
  };
}

type FormState = ReturnType<typeof emptyForm>;

type PreviewResponse = {
  sms: {
    body: string;
    encoding: 'gsm7' | 'unicode';
    characters: number;
    pages: number;
    remainingOnPage: number;
    publicUrl: string;
  };
  pricing: { eligibleRecipients: number; priceKobo: number; packageName: string };
};

export default function CreateAd({ freeStandingId }: { freeStandingId?: string }) {
  const params = useParams<{ id?: string }>();
  const id = params?.id;
  const router = useRouter();
  const { ads, profile, addAd, updateAd, startPayment } = useStore();
  const existing = id ? ads.find((ad) => ad.id === id) : undefined;
  const compensated = Boolean(freeStandingId) && !existing;

  const [form, setForm] = useState<FormState>(emptyForm);
  const [packageCode, setPackageCode] = useState<PackageCode | ''>('');
  const [initialized, setInitialized] = useState(!id);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [smsPreview, setSmsPreview] = useState<PreviewResponse | null>(null);

  const alreadyPaid = existing?.paymentStatus === 'successful';
  // Campaigns submitted before paid packages existed have no order and are
  // grandfathered: editing them must not push the advertiser into checkout.
  const legacyCampaign = Boolean(
    existing &&
      !existing.package &&
      existing.paymentStatus === null &&
      existing.submissionStatus !== 'draft' &&
      existing.submissionStatus !== 'awaiting_payment',
  );
  const needsPayment = !alreadyPaid && !legacyCampaign && !compensated;
  const packageLocked = alreadyPaid || legacyCampaign || compensated;
  const selectedPackage = PACKAGES.find((item) => item.code === packageCode) ?? null;

  useEffect(() => {
    if (!id) return;
    if (existing && !initialized) {
      setForm({
        businessName: existing.businessName || profile.business || '',
        title: existing.title,
        message: existing.message,
        category: existing.category || 'General Products & Services',
        contactPhone: existing.contactPhone,
        websiteUrl: existing.websiteUrl,
        instagramUrl: existing.instagramUrl,
        facebookUrl: existing.facebookUrl,
        otherSocialUrl: existing.otherSocialUrl,
      });
      setPackageCode((existing.package?.code as PackageCode) || '');
      setPreview(existing.mediaUrl || '');
      setInitialized(true);
    }
  }, [existing, id, initialized, profile.business]);

  useEffect(() => {
    if (!id && profile && !initialized) {
      setForm((current) => ({
        ...current,
        contactPhone: current.contactPhone || profile.phone,
        businessName: current.businessName || profile.business || profile.name,
      }));
    }
  }, [id, profile, initialized]);

  // Exact message preview from the server: the real page count (GSM-7 vs
  // Unicode), the public advertisement URL and the eligible audience size.
  useEffect(() => {
    const timer = setTimeout(() => {
      if (!form.title.trim() && !form.message.trim()) {
        setSmsPreview(null);
        return;
      }
      fetch('/api/sms/preview', {
        method: 'POST',
        headers: { 'content-type': 'application/json' },
        body: JSON.stringify({
          businessName: form.businessName,
          title: form.title,
          message: form.message,
          packageCode: packageCode || undefined,
          advertisementId: id,
        }),
      })
        .then((response) => (response.ok ? response.json() : null))
        .then((data) => setSmsPreview(data))
        .catch(() => undefined);
    }, 450);
    return () => clearTimeout(timer);
  }, [form.businessName, form.title, form.message, packageCode, id]);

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
    let put: Response;
    try {
      put = await fetch(upload.uploadUrl, {
        method: 'PUT',
        headers: { 'content-type': file.type },
        body: file,
      });
    } catch {
      throw new Error(
        'The image could not be uploaded because the storage bucket did not allow this site. Ask Quick Ads support to check the R2 CORS rule.',
      );
    }
    if (!put.ok) throw new Error('Media upload failed. Check the R2 bucket CORS configuration.');
    return { key: upload.key, type: 'image' as const, mimeType: file.type, size: file.size };
  };

  const validateForm = () => {
    const fields: Record<string, string> = {};
    if (form.businessName.trim().length < 2) fields.businessName = 'Enter your business or sender name';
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
    if (!saveAsDraft && !compensated && !packageCode) {
      setServerError('Choose an advertising package to continue.');
      return;
    }
    setBusy(true);
    setServerError('');
    try {
      const media = await uploadMedia();
      const payload: AdInput = {
        ...form,
        ...(media ? { media } : {}),
        ...(packageCode && !compensated ? { packageCode } : {}),
        ...(compensated && freeStandingId ? { freeAdStandingId: freeStandingId } : {}),
        ...(saveAsDraft ? { draft: true } : {}),
      };
      const ad = existing ? await updateAd(existing.id, payload) : await addAd(payload);

      if (saveAsDraft) {
        toast.success('Draft saved');
        router.push(`/app/ads/${ad.id}`);
        return;
      }

      if (compensated) {
        toast.success('Your complimentary advertisement has been submitted.');
        router.push(`/app/ads/${ad.id}`);
        return;
      }

      if (needsPayment) {
        try {
          const payment = await startPayment(ad.id, packageCode || undefined);
          window.location.assign(payment.authorizationUrl);
          return;
        } catch (paymentError) {
          const message =
            paymentError instanceof Error ? paymentError.message : 'Could not start the payment.';
          toast.error(`Advertisement saved, but payment could not start: ${message}`);
          router.push(`/app/ads/${ad.id}`);
          return;
        }
      }

      toast.success(existing ? 'Advertisement updated' : 'Advertisement saved');
      router.push(`/app/ads/${ad.id}`);
    } catch (caught) {
      const message = caught instanceof Error ? caught.message : 'Could not save the advertisement.';
      setServerError(message);
      toast.error(message);
    } finally {
      setBusy(false);
    }
  };

  if (id && !initialized) {
    return <div className="py-20 text-center text-sm text-default-500">Loading advertisement…</div>;
  }
  if (id && initialized && !existing) {
    return <div className="py-20 text-center text-sm text-default-500">Advertisement not found.</div>;
  }

  const detailsComplete =
    form.businessName.trim().length >= 2 &&
    form.title.trim().length >= 3 &&
    form.message.trim().length >= 10 &&
    form.contactPhone.trim().length > 0;
  const canSubmit = detailsComplete && (!needsPayment || Boolean(packageCode));
  const submitLabel = compensated
    ? 'Submit complimentary advertisement'
    : needsPayment
      ? 'Continue to payment'
      : 'Save changes';
  const landingImage = preview || existing?.mediaUrl || '';

  return (
    <div className="relative isolate flex flex-col gap-6 [&>*:not(img)]:relative">
      <img src="https://images.fillout.com/917623/v8v5aazidi/generated-images/cBmcsZfAP2tUCeJ7QZdEkb/img_H4MIKyVc9joyDi4e.jpg" alt="Character writing with a pen" className="character pointer-events-none absolute -top-4 right-0 -z-0 hidden h-[340px] w-auto opacity-95 md:block lg:h-[400px]" />
      <PageHeader
        eyebrow={existing ? 'Edit campaign' : compensated ? 'Free advertisement' : 'New campaign'}
        title={existing ? 'Edit your advertisement' : 'Create an advertisement'}
        subtitle="Write your advertisement, choose a package and pay once. Quick Ads distributes it through telecom services to real phones across Nigeria."
      />
      <div className="grid gap-6 lg:grid-cols-[1fr_320px]">
        <div className="flex flex-col gap-4">
          {compensated && (
            <div className="flex items-start gap-3 rounded-large border border-success-200 bg-success-50 px-4 py-3 text-sm text-success-800">
              <Gift className="mt-0.5 h-4 w-4 shrink-0" />
              <p>
                Your complimentary placement is ready. Complete this advertisement and submit it — no payment is
                required. It uses the package from your affected purchase.
              </p>
            </div>
          )}

          <Panel title="Advertisement image (optional)">
            <label className="flex cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-large border border-dashed border-default-300 bg-default-50 px-6 py-8 text-center transition-colors hover:border-primary">
              {preview ? (
                <img src={preview} alt="Selected advertisement creative" className="mb-2 max-h-48 rounded-medium object-contain" />
              ) : (
                <UploadCloud className="h-8 w-8 text-default-400" />
              )}
              <p className="text-sm font-medium">{file?.name || (preview ? 'Replace image' : 'Upload an image')}</p>
              <p className="text-xs text-default-500">
                The image appears on your public advertisement page. The text message is a short introduction with the link.
              </p>
              <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pickMedia} />
            </label>
          </Panel>

          <Panel title="Advertisement details">
            <div className="flex flex-col gap-5">
              <Input
                label="Business or sender name"
                labelPlacement="outside"
                placeholder="e.g. Mama Ada's Kitchen"
                description="Used in the message and at the top of your public advertisement page."
                variant="bordered"
                value={form.businessName}
                onValueChange={(value) => set('businessName', value)}
                isInvalid={!!errors.businessName}
                errorMessage={errors.businessName}
              />
              <Input label="Advertisement title" labelPlacement="outside" placeholder="e.g. Pepper Sauce Combo" variant="bordered" value={form.title} onValueChange={(value) => set('title', value)} isInvalid={!!errors.title} errorMessage={errors.title} />
              <Select
                label="Category"
                labelPlacement="outside"
                variant="bordered"
                selectedKeys={[form.category]}
                onSelectionChange={(keys) => set('category', String(Array.from(keys)[0] || 'General Products & Services'))}
              >
                {DISCOVERY_CATEGORIES.map((category) => (
                  <SelectItem key={category}>{category}</SelectItem>
                ))}
              </Select>
              <Textarea label="Advertisement description" labelPlacement="outside" placeholder="What makes it worth contacting you about?" variant="bordered" minRows={4} value={form.message} onValueChange={(value) => set('message', value)} isInvalid={!!errors.message} errorMessage={errors.message} />
              <Input label="Contact phone" labelPlacement="outside" variant="bordered" value={form.contactPhone || ''} onValueChange={(value) => set('contactPhone', value)} isInvalid={!!errors.contactPhone} errorMessage={errors.contactPhone} />
              <div className="flex flex-col gap-4 sm:grid sm:grid-cols-2">
                <Input label="Website URL (optional)" labelPlacement="outside" placeholder="https://…" variant="bordered" value={form.websiteUrl || ''} onValueChange={(value) => set('websiteUrl', value)} isInvalid={!!errors.websiteUrl} errorMessage={errors.websiteUrl} />
                <Input label="Instagram (optional)" labelPlacement="outside" placeholder="instagram.com/…" variant="bordered" value={form.instagramUrl || ''} onValueChange={(value) => set('instagramUrl', value)} isInvalid={!!errors.instagramUrl} errorMessage={errors.instagramUrl} />
                <Input label="Facebook (optional)" labelPlacement="outside" placeholder="facebook.com/…" variant="bordered" value={form.facebookUrl || ''} onValueChange={(value) => set('facebookUrl', value)} isInvalid={!!errors.facebookUrl} errorMessage={errors.facebookUrl} />
                <Input label="Other social link (optional)" labelPlacement="outside" placeholder="https://…" variant="bordered" value={form.otherSocialUrl || ''} onValueChange={(value) => set('otherSocialUrl', value)} isInvalid={!!errors.otherSocialUrl} errorMessage={errors.otherSocialUrl} />
              </div>
            </div>
          </Panel>

          <Panel title="Audience">
            <div className="flex flex-col gap-3 text-sm">
              <p className="text-default-500">
                Quick Ads sends only to eligible contacts with recorded consent, no Do-Not-Disturb registration and no
                opt-out on file. Suppressed numbers are always excluded.
              </p>
              <div className="grid gap-2 sm:grid-cols-3">
                <div className="rounded-medium border border-default-200 px-3 py-2"><p className="text-[11px] uppercase tracking-wide text-default-500">Eligible now</p><p className="mt-0.5 text-lg font-semibold">{smsPreview?.pricing.eligibleRecipients ?? '—'}</p></div>
                <div className="rounded-medium border border-default-200 px-3 py-2"><p className="text-[11px] uppercase tracking-wide text-default-500">Message pages</p><p className="mt-0.5 text-lg font-semibold">{smsPreview?.sms.pages ?? '—'}</p></div>
                <div className="rounded-medium border border-default-200 px-3 py-2"><p className="text-[11px] uppercase tracking-wide text-default-500">Delivery</p><p className="mt-0.5 text-lg font-semibold">Telecom</p></div>
              </div>
              <p className="text-xs text-default-500">
                Your package target is {packageCode ? (PACKAGES.find((item) => item.code === packageCode)?.targetReach ?? 0) : compensated ? 'set by your complimentary placement' : 'set when you choose a package'} recipients. Recipients are paced across the campaign window.
              </p>
            </div>
          </Panel>

          {compensated ? (
            <Panel title="Complimentary placement">
              <p className="text-sm text-default-500">
                One advertisement placement has been granted as compensation for the earlier platform disruption. It is
                used only when you submit this advertisement and cannot be claimed again.
              </p>
            </Panel>
          ) : (
            <Panel title="Advertising package">
              <div className="flex flex-col gap-4">
                <p className="text-sm text-default-500">
                  One payment per campaign. No subscription, no recurring billing and no automatic renewal.
                </p>
                <div className="grid gap-3 sm:grid-cols-3">
                  {PACKAGES.map((item) => {
                    const active = packageCode === item.code;
                    return (
                      <button
                        key={item.code}
                        type="button"
                        disabled={packageLocked}
                        onClick={() => setPackageCode(item.code)}
                        className={`relative isolate flex flex-col gap-1 overflow-hidden rounded-large border p-4 text-left transition-colors ${
                          active ? 'border-primary bg-orange-50/60 ring-1 ring-primary' : 'border-default-200 hover:border-primary/50'
                        } ${packageLocked ? 'cursor-not-allowed opacity-70' : ''}`}
                      >
                        <PackageArt code={item.code} className="opacity-80" />
                        <span className="relative z-10 flex items-center justify-between">
                          <span className="text-sm font-semibold">{item.name}</span>
                          {active && <span className="grid h-5 w-5 place-items-center rounded-full bg-primary text-white"><Check className="h-3 w-3" /></span>}
                        </span>
                        <span className="relative z-10 text-2xl font-semibold tracking-tight">{formatNaira(item.price)}</span>
                        <span className="relative z-10 text-xs font-medium text-primary">{item.targetReach}+ reach target</span>
                        <span className="relative z-10 text-[11px] text-default-500">Spread over {item.durationDays} days</span>
                        <span className="relative z-10 mt-1 text-xs text-default-500">{item.summary}</span>
                      </button>
                    );
                  })}
                </div>
                {alreadyPaid && (
                  <p className="rounded-medium border border-success-200 bg-success-50 px-3 py-2 text-sm text-success-700">
                    This campaign is already paid for. The package cannot be changed.
                  </p>
                )}
                {legacyCampaign && (
                  <p className="rounded-medium border border-default-200 bg-default-50 px-3 py-2 text-sm text-default-600">
                    This campaign was submitted before paid packages. No payment is required and no package can be added.
                  </p>
                )}
              </div>
            </Panel>
          )}

          {selectedPackage && needsPayment && (
            <div className="flex flex-wrap items-center justify-between gap-3 rounded-large border border-default-200 bg-default-50 px-4 py-3">
              <div>
                <p className="text-xs uppercase tracking-wide text-default-500">Campaign total</p>
                <p className="text-xl font-semibold tracking-tight">{formatNaira(selectedPackage.price)}</p>
                <p className="text-xs text-default-500">{selectedPackage.name} · {selectedPackage.targetReach}+ reach target over {selectedPackage.durationDays} days</p>
              </div>
              <p className="flex items-center gap-1.5 text-xs text-default-500"><CreditCard className="h-4 w-4" />Secure checkout with Paystack</p>
            </div>
          )}

          <QuickAdsBanner />
          {serverError && <p className="rounded-medium border border-danger-200 bg-danger-50 px-3 py-2 text-sm text-danger-700">{serverError}</p>}
          <div className="flex flex-wrap gap-2">
            <Button color="primary" className="font-medium" isLoading={busy} isDisabled={!canSubmit} onPress={() => void submit(false)}>{submitLabel}</Button>
            {!existing && !compensated && <Button variant="bordered" className="font-medium" isLoading={busy} onPress={() => void submit(true)}>Save draft</Button>}
            <Button variant="light" onPress={() => router.back()}>Cancel</Button>
          </div>
        </div>

        <div className="flex flex-col gap-4 lg:sticky lg:top-24 lg:h-fit">
          <div>
            <p className="mb-3 flex items-center gap-1.5 text-sm font-medium text-default-500"><Smartphone className="h-4 w-4" />Message preview</p>
            <Card shadow="sm" className="border border-default-200 bg-default-50">
              <CardBody className="p-3">
                <div className="rounded-large rounded-tl-sm border border-default-200 bg-white p-3 shadow-sm">
                  <div className="flex items-center gap-1.5 border-b border-default-100 pb-2 text-xs font-medium text-default-500"><MessageSquare className="h-3.5 w-3.5" />{form.businessName || 'Your business'}</div>
                  <p className="mt-2 whitespace-pre-line break-words text-sm text-zinc-800">
                    {smsPreview?.sms.body || 'Your message introduction will appear here.'}
                  </p>
                </div>
                <div className="mt-3 flex items-center justify-between text-xs text-default-500">
                  <span>{smsPreview?.sms.encoding === 'unicode' ? 'Unicode' : 'GSM-7'} · {smsPreview?.sms.characters ?? 0} characters</span>
                  <span className="font-medium text-foreground">{smsPreview?.sms.pages ?? 0} message page{(smsPreview?.sms.pages ?? 0) === 1 ? '' : 's'}</span>
                </div>
                {smsPreview && smsPreview.sms.pages > 1 && (
                  <p className="mt-1 text-[11px] text-warning-600">Longer than one page, so each recipient uses {smsPreview.sms.pages} pages.</p>
                )}
                <p className="mt-2 break-all text-[11px] text-default-400">{smsPreview?.sms.publicUrl || 'Your public advertisement link will appear here.'}</p>
              </CardBody>
            </Card>
          </div>

          <div>
            <p className="mb-3 flex items-center gap-1.5 text-sm font-medium text-default-500"><Globe className="h-4 w-4" />Public advertisement page</p>
            <div className="overflow-hidden rounded-large border border-default-200 bg-background shadow-sm">
              {landingImage ? (
                <img src={landingImage} alt="Advertisement preview" className="max-h-48 w-full object-cover" />
              ) : (
                <div className="flex h-28 items-center justify-center bg-gradient-to-br from-orange-100 to-orange-50 text-xs font-medium text-primary">
                  Your image appears here
                </div>
              )}
              <div className="flex flex-col gap-2 p-4">
                <p className="text-xs font-semibold text-primary">{form.businessName || 'Your business'}</p>
                <p className="text-base font-semibold leading-tight">{form.title || 'Your advertisement title'}</p>
                <p className="line-clamp-4 whitespace-pre-line text-xs text-default-500">{form.message || 'Your full advertisement description appears on the public page.'}</p>
                <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-default-500">
                  {form.contactPhone && <span className="inline-flex items-center gap-1 rounded-full border border-default-200 px-2 py-1"><Phone className="h-3 w-3" />Call</span>}
                  {form.websiteUrl && <span className="inline-flex items-center gap-1 rounded-full border border-default-200 px-2 py-1"><Globe className="h-3 w-3" />Website</span>}
                </div>
              </div>
            </div>
            <p className="mt-2 text-[11px] text-default-400">
              Anyone with the link can open this page without signing in. The final link is created when you save.
            </p>
          </div>

          {selectedPackage && (
            <p className="text-xs text-default-500">
              Aimed at {selectedPackage.targetReach}+ eligible recipients over {selectedPackage.durationDays} days. Reach figures are targets, not guaranteed deliveries.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
