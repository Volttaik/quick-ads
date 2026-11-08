'use client';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { toast } from 'sonner';
import {
  AlertCircle,
  CreditCard,
  Gift,
  Globe,
  ImagePlus,
  Lock,
  MessageSquare,
  Phone,
  Signal,
  Smartphone,
  UploadCloud,
  X,
} from 'lucide-react';
import { Button, Card, CardBody, Chip, Input, Select, SelectItem, Textarea } from '@heroui/react';
import { PageHeader, Panel } from '@/components/ui';
import QuickAdsBanner from '@/components/QuickAdsBanner';
import { PackageSelector } from '@/components/PackageSelector';
import { DISCOVERY_CATEGORIES } from '@/lib/constants';
import { useStore } from '@/lib/store';
import {
  PACKAGES,
  formatMessages,
  formatNaira,
  normalizePackageCode,
  type PackageCode,
} from '@/lib/packages';
import type { AdInput, CompensationStanding } from '@/lib/types';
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
};

function fileSize(bytes: number) {
  if (!bytes) return '';
  return bytes >= 1024 * 1024 ? `${(bytes / (1024 * 1024)).toFixed(1)} MB` : `${Math.round(bytes / 1024)} KB`;
}

export default function CreateAd({ freeStandingId }: { freeStandingId?: string }) {
  const params = useParams<{ id?: string }>();
  const id = params?.id;
  const router = useRouter();
  const { ads, profile, addAd, updateAd, startPayment } = useStore();
  const existing = id ? ads.find((ad) => ad.id === id) : undefined;
  const compensated = Boolean(freeStandingId) && !existing;

  const [form, setForm] = useState<FormState>(emptyForm);
  const [packageCode, setPackageCode] = useState<PackageCode | ''>('');
  const [initialized, setInitialized] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [serverError, setServerError] = useState('');
  const [busy, setBusy] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [preview, setPreview] = useState('');
  const [uploadProgress, setUploadProgress] = useState(0);
  const [smsPreview, setSmsPreview] = useState<PreviewResponse | null>(null);
  const [standing, setStanding] = useState<CompensationStanding | null>(null);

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
      // Retired package codes are mapped to their current tier, so an unpaid
      // old checkout is priced from the live catalogue.
      setPackageCode(normalizePackageCode(existing.package?.code));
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
      setInitialized(true);
    }
  }, [id, profile, initialized]);

  // The complimentary placement carries its own package; show the customer
  // exactly what will be applied without exposing internal order details.
  useEffect(() => {
    if (!compensated) return;
    let cancelled = false;
    fetch('/api/compensation', { cache: 'no-store', credentials: 'same-origin' })
      .then((response) => (response.ok ? response.json() : null))
      .then((data: { availableStandings?: CompensationStanding[]; available?: CompensationStanding | null } | null) => {
        if (cancelled || !data) return;
        const match =
          data.availableStandings?.find((item) => item.id === freeStandingId) ||
          data.available ||
          null;
        setStanding(match);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [compensated, freeStandingId]);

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

  const releasePreview = () => {
    if (preview.startsWith('blob:')) URL.revokeObjectURL(preview);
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
    releasePreview();
    setPreview(URL.createObjectURL(selected));
    event.target.value = '';
  };

  const clearMedia = () => {
    releasePreview();
    setFile(null);
    setPreview(existing?.mediaUrl || '');
    setUploadProgress(0);
  };

  const uploadMedia = async () => {
    if (!file) return undefined;
    setUploadProgress(1);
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
    await new Promise<void>((resolve, reject) => {
      const request = new XMLHttpRequest();
      request.open('PUT', upload.uploadUrl as string);
      request.setRequestHeader('content-type', file.type);
      request.upload.onprogress = (event) => {
        if (event.lengthComputable) {
          setUploadProgress(Math.max(1, Math.min(99, Math.round((event.loaded / event.total) * 100))));
        }
      };
      request.onload = () => {
        if (request.status >= 200 && request.status < 300) resolve();
        else reject(new Error('Media upload failed. Check the storage bucket CORS configuration.'));
      };
      request.onerror = () =>
        reject(
          new Error(
            'The image could not be uploaded because the storage bucket did not allow this site. Ask Quick Ads support to check the R2 CORS rule.',
          ),
        );
      request.send(file);
    });
    setUploadProgress(100);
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
        // A paid or grandfathered campaign keeps the package it was bought
        // with; only an unpaid checkout may choose or change one.
        ...(needsPayment && packageCode ? { packageCode } : {}),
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
          toast.success('Opening secure checkout…');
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
      setUploadProgress(0);
    }
  };

  if (id && !initialized) {
    return (
      <div className="flex flex-col gap-6" aria-busy="true" aria-live="polite">
        <div className="h-24 animate-pulse rounded-large bg-default-100" />
        <div className="h-44 animate-pulse rounded-large bg-default-100" />
        <div className="grid gap-6 lg:grid-cols-[1fr_340px]">
          <div className="h-96 animate-pulse rounded-large bg-default-100" />
          <div className="h-80 animate-pulse rounded-large bg-default-100" />
        </div>
        <p className="sr-only">Loading advertisement…</p>
      </div>
    );
  }
  if (id && initialized && !existing) {
    return <div className="py-20 text-center text-sm text-default-500">Advertisement not found.</div>;
  }

  const detailsComplete =
    form.businessName.trim().length >= 2 &&
    form.title.trim().length >= 3 &&
    form.message.trim().length >= 10 &&
    form.contactPhone.trim().length > 0;
  const canSubmit = detailsComplete && (compensated || !needsPayment || Boolean(packageCode));
  const submitLabel = compensated
    ? 'Submit complimentary advertisement'
    : needsPayment
      ? 'Continue to payment'
      : 'Save changes';
  const landingImage = preview || existing?.mediaUrl || '';
  const previewBody =
    smsPreview?.sms.body.replace(/\/a\/[0-9a-f-]{36}/i, '/a/your-advertisement') ||
    'Your message introduction will appear here.';
  const price = compensated
    ? 0
    : selectedPackage?.price ?? (existing?.package?.price || 0);
  const messageCount = compensated
    ? standing?.targetReach || 0
    : selectedPackage?.messages || existing?.package?.targetReach || 0;
  const planName = compensated
    ? standing?.packageName || 'Complimentary placement'
    : selectedPackage?.name || existing?.package?.name || '';
  const packageSummary =
    messageCount > 0
      ? `${formatMessages(messageCount)} messages${compensated ? '' : ' · one-time payment'}`
      : legacyCampaign
        ? 'No package or payment required for this campaign.'
        : 'Pick the reach that fits your campaign.';
  const summaryValueClass =
    planName || legacyCampaign
      ? 'mt-0.5 font-semibold'
      : 'mt-0.5 text-sm font-medium text-default-500';
  const showPrice = compensated || Boolean(planName) || legacyCampaign;
  const priceLabel = compensated ? 'No payment' : planName ? formatNaira(price) : 'No charge';

  return (
    <div className="relative isolate flex flex-col gap-6 [&>*:not(img)]:relative">
      <img
        src="https://images.fillout.com/917623/v8v5aazidi/generated-images/cBmcsZfAP2tUCeJ7QZdEkb/img_H4MIKyVc9joyDi4e.jpg"
        alt=""
        aria-hidden="true"
        className="character pointer-events-none absolute -top-4 right-0 -z-0 hidden h-[340px] w-auto opacity-95 md:block lg:h-[400px]"
      />
      <PageHeader
        eyebrow={existing ? 'Edit campaign' : compensated ? 'Complimentary placement' : 'New campaign'}
        title={existing ? 'Edit your advertisement' : 'Create an advertisement'}
        subtitle="Choose a package at the top, add your creative and pay once. Quick Ads distributes your advertisement to real phones across Nigeria."
      />

      {compensated ? (
        <div className="flex flex-col gap-3 rounded-large border border-success-200 bg-success-50 px-4 py-4 sm:flex-row sm:items-center">
          <span className="grid h-10 w-10 shrink-0 place-items-center rounded-full bg-white text-success-600 shadow-sm">
            <Gift className="h-5 w-5" />
          </span>
          <div className="min-w-0 flex-1">
            <p className="text-sm font-semibold text-success-800">Your complimentary placement is ready</p>
            <p className="text-sm text-success-700">
              {standing
                ? `${standing.packageName} · ${formatMessages(standing.targetReach)} messages over ${standing.durationDays} days.`
                : 'It uses the package from your affected purchase.'}{' '}
              Complete this advertisement and submit it — no payment is required.
            </p>
          </div>
          <Chip size="sm" variant="flat" color="success" className="w-fit bg-white font-medium">
            No payment
          </Chip>
        </div>
      ) : packageLocked ? (
        <Panel
          title="Your package"
          action={
            <span className="flex items-center gap-1.5 text-xs font-medium text-default-500">
              <Lock className="h-3.5 w-3.5" /> Locked
            </span>
          }
        >
          {existing?.package ? (
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="min-w-0">
                <p className="font-semibold">{existing.package.name}</p>
                <p className="text-sm text-default-500">
                  {formatMessages(existing.package.targetReach)} messages · {existing.package.durationDays}-day distribution
                </p>
              </div>
              <div className="text-right">
                <p className="text-xl font-semibold tracking-tight">
                  {existing.compensationApplied ? 'Complimentary' : formatNaira(existing.package.price)}
                </p>
                <p className="text-xs text-default-500">
                  {alreadyPaid ? 'Already paid' : 'No payment required'}
                </p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-default-500">
              This campaign was submitted before paid packages. No payment is required and no package can be added.
            </p>
          )}
        </Panel>
      ) : (
        <Card shadow="sm" className="border border-default-200">
          <CardBody className="p-4 sm:p-5">
            <PackageSelector value={packageCode} onChange={setPackageCode} />
          </CardBody>
        </Card>
      )}

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_340px]">
        <div className="flex min-w-0 flex-col gap-4">
          <Panel title="Advertisement image" action={<span className="text-xs text-default-500">Optional</span>}>
            <div className="flex flex-col gap-4 sm:flex-row">
              <label className="group relative flex min-h-[168px] flex-1 cursor-pointer flex-col items-center justify-center gap-2 overflow-hidden rounded-large border border-dashed border-default-300 bg-default-50 px-5 py-6 text-center transition-colors hover:border-primary/60 hover:bg-orange-50/40">
                {preview ? (
                  <>
                    <img src={preview} alt="Advertisement creative preview" className="max-h-52 rounded-medium object-contain" />
                    <span className="absolute inset-x-0 bottom-0 bg-black/55 py-1.5 text-xs font-medium text-white opacity-0 transition-opacity group-hover:opacity-100">
                      Click to replace
                    </span>
                  </>
                ) : (
                  <>
                    <span className="grid h-11 w-11 place-items-center rounded-full bg-white text-primary shadow-sm">
                      <ImagePlus className="h-5 w-5" />
                    </span>
                    <p className="text-sm font-medium">Add a creative</p>
                    <p className="text-xs text-default-500">JPG, PNG or WebP · up to 10 MB</p>
                  </>
                )}
                <input type="file" accept="image/jpeg,image/png,image/webp" className="hidden" onChange={pickMedia} />
              </label>

              <div className="flex w-full flex-col gap-2 sm:w-52">
                <p className="text-sm font-medium">Your creative</p>
                <p className="text-xs leading-relaxed text-default-500">
                  The image appears on your public advertisement page. The text message is a short introduction that links to it.
                </p>
                {file ? (
                  <div className="rounded-medium border border-default-200 bg-background px-3 py-2">
                    <div className="flex items-start gap-2">
                      <UploadCloud className="mt-0.5 h-4 w-4 shrink-0 text-primary" />
                      <div className="min-w-0 flex-1">
                        <p className="truncate text-xs font-medium">{file.name}</p>
                        <p className="text-[11px] text-default-500">{fileSize(file.size)}</p>
                      </div>
                      <button
                        type="button"
                        onClick={clearMedia}
                        aria-label="Remove selected image"
                        className="text-default-400 transition-colors hover:text-danger"
                      >
                        <X className="h-3.5 w-3.5" />
                      </button>
                    </div>
                    {uploadProgress > 0 && uploadProgress < 100 && (
                      <div className="mt-2">
                        <div className="h-1.5 overflow-hidden rounded-full bg-default-100">
                          <div
                            className="h-full rounded-full bg-primary transition-[width] duration-200"
                            style={{ width: `${uploadProgress}%` }}
                          />
                        </div>
                        <p className="mt-1 text-[11px] text-default-500">Uploading {uploadProgress}%</p>
                      </div>
                    )}
                    {uploadProgress === 100 && <p className="mt-1 text-[11px] text-success-600">Uploaded</p>}
                  </div>
                ) : preview ? (
                  <p className="rounded-medium border border-default-200 bg-background px-3 py-2 text-xs text-default-500">
                    Current image saved with this advertisement. Choose a new file to replace it.
                  </p>
                ) : (
                  <p className="text-xs text-default-400">No image selected yet.</p>
                )}
              </div>
            </div>
          </Panel>

          <Panel title="Advertisement details">
            <div className="flex flex-col gap-5">
              <div className="grid gap-4 sm:grid-cols-2">
                <Input
                  label="Business or sender name"
                  labelPlacement="outside"
                  placeholder="e.g. Mama Ada's Kitchen"
                  description="Appears in the message and at the top of your public page."
                  variant="bordered"
                  value={form.businessName}
                  onValueChange={(value) => set('businessName', value)}
                  isInvalid={!!errors.businessName}
                  errorMessage={errors.businessName}
                  isRequired
                />
                <Input
                  label="Contact phone"
                  labelPlacement="outside"
                  placeholder="e.g. 0801 234 5678"
                  description="Interested buyers call this number directly."
                  variant="bordered"
                  value={form.contactPhone || ''}
                  onValueChange={(value) => set('contactPhone', value)}
                  isInvalid={!!errors.contactPhone}
                  errorMessage={errors.contactPhone}
                  isRequired
                />
              </div>
              <Input
                label="Advertisement title"
                labelPlacement="outside"
                placeholder="e.g. Pepper Sauce Combo"
                variant="bordered"
                value={form.title}
                onValueChange={(value) => set('title', value)}
                isInvalid={!!errors.title}
                errorMessage={errors.title}
                isRequired
              />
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
              <Textarea
                label="Advertisement description"
                labelPlacement="outside"
                placeholder="What makes it worth contacting you about?"
                description="A clear, specific offer works best."
                variant="bordered"
                minRows={4}
                value={form.message}
                onValueChange={(value) => set('message', value)}
                isInvalid={!!errors.message}
                errorMessage={errors.message}
                isRequired
              />

              <div className="border-t border-default-100 pt-4">
                <p className="text-sm font-medium">Links</p>
                <p className="mb-3 text-xs text-default-500">Optional. These buttons appear on your public advertisement page.</p>
                <div className="grid gap-4 sm:grid-cols-2">
                  <Input label="Website" labelPlacement="outside" placeholder="https://…" variant="bordered" value={form.websiteUrl || ''} onValueChange={(value) => set('websiteUrl', value)} isInvalid={!!errors.websiteUrl} errorMessage={errors.websiteUrl} />
                  <Input label="Instagram" labelPlacement="outside" placeholder="instagram.com/…" variant="bordered" value={form.instagramUrl || ''} onValueChange={(value) => set('instagramUrl', value)} isInvalid={!!errors.instagramUrl} errorMessage={errors.instagramUrl} />
                  <Input label="Facebook" labelPlacement="outside" placeholder="facebook.com/…" variant="bordered" value={form.facebookUrl || ''} onValueChange={(value) => set('facebookUrl', value)} isInvalid={!!errors.facebookUrl} errorMessage={errors.facebookUrl} />
                  <Input label="Other social link" labelPlacement="outside" placeholder="https://…" variant="bordered" value={form.otherSocialUrl || ''} onValueChange={(value) => set('otherSocialUrl', value)} isInvalid={!!errors.otherSocialUrl} errorMessage={errors.otherSocialUrl} />
                </div>
              </div>
            </div>
          </Panel>

          <Panel title={compensated ? 'Complimentary placement' : needsPayment ? 'Checkout' : 'Campaign summary'}>
            <div className="flex flex-col gap-4">
              <div className="flex flex-col gap-2 rounded-large border border-default-200 bg-default-50/70 p-4">
                <div className="flex flex-col gap-1 sm:flex-row sm:items-start sm:justify-between sm:gap-3">
                  <div className="min-w-0">
                    <p className="text-[11px] uppercase tracking-[0.1em] text-default-500">Selected package</p>
                    <p className={summaryValueClass}>
                      {planName || (legacyCampaign ? 'Legacy campaign' : 'No package selected')}
                    </p>
                    <p className="text-xs text-default-500">{packageSummary}</p>
                  </div>
                  {showPrice && (
                    <p className="shrink-0 text-xl font-semibold tracking-tight sm:text-right">{priceLabel}</p>
                  )}
                </div>
                <div className="mt-1 flex flex-wrap items-center gap-x-4 gap-y-1 border-t border-default-200/70 pt-2 text-xs text-default-500">
                  <span className="flex items-center gap-1.5">
                    <Signal className="h-3.5 w-3.5 text-primary" /> Telecommunication
                  </span>
                  {selectedPackage && <span>{selectedPackage.durationDays}-day distribution</span>}
                  {compensated && standing && <span>{standing.durationDays}-day distribution</span>}
                </div>
              </div>

              {serverError && (
                <p role="alert" className="flex items-start gap-2 rounded-medium border border-danger-200 bg-danger-50 px-3 py-2 text-sm text-danger-700">
                  <AlertCircle className="mt-0.5 h-4 w-4 shrink-0" />
                  <span>{serverError}</span>
                </p>
              )}

              <div className="flex flex-wrap items-center gap-2">
                <Button
                  color="primary"
                  className="font-medium"
                  isLoading={busy}
                  isDisabled={!canSubmit}
                  onPress={() => void submit(false)}
                >
                  {submitLabel}
                </Button>
                {!existing && !compensated && (
                  <Button variant="bordered" className="font-medium" isLoading={busy} onPress={() => void submit(true)}>
                    Save draft
                  </Button>
                )}
                <Button variant="light" onPress={() => router.back()}>
                  Cancel
                </Button>
              </div>

              <p className="flex items-center gap-1.5 text-[11px] text-default-500">
                <CreditCard className="h-3.5 w-3.5" />
                {compensated
                  ? 'This placement is applied automatically when you submit. No card is charged.'
                  : alreadyPaid
                    ? 'This campaign is already paid for.'
                    : 'Secure checkout with Paystack. The amount shown is the amount charged.'}
              </p>
            </div>
          </Panel>

          <QuickAdsBanner />
        </div>

        <div className="flex min-w-0 flex-col gap-4 lg:sticky lg:top-24 lg:h-fit">
          <div>
            <p className="mb-3 flex items-center gap-1.5 text-sm font-medium text-default-500">
              <Smartphone className="h-4 w-4" /> Message preview
            </p>
            <Card shadow="sm" className="border border-default-200 bg-default-50">
              <CardBody className="p-3">
                <div className="rounded-large rounded-tl-sm border border-default-200 bg-white p-3 shadow-sm dark:bg-content1">
                  <div className="flex items-center gap-1.5 border-b border-default-100 pb-2 text-xs font-medium text-default-500">
                    <MessageSquare className="h-3.5 w-3.5" />
                    {form.businessName || 'Your business'}
                  </div>
                  <p className="mt-2 whitespace-pre-line break-words text-sm text-zinc-800 dark:text-default-700">
                    {previewBody}
                  </p>
                </div>
                <p className="mt-3 flex items-center gap-1.5 text-[11px] text-default-500">
                  <Signal className="h-3.5 w-3.5 text-primary" /> Delivered by telecommunication
                </p>
              </CardBody>
            </Card>
          </div>

          <div>
            <p className="mb-3 flex items-center gap-1.5 text-sm font-medium text-default-500">
              <Globe className="h-4 w-4" /> Public advertisement page
            </p>
            <div className="overflow-hidden rounded-large border border-default-200 bg-background shadow-sm">
              {landingImage ? (
                <img src={landingImage} alt="Advertisement landing page preview" className="max-h-48 w-full object-cover" />
              ) : (
                <div className="flex h-28 items-center justify-center bg-gradient-to-br from-orange-100 to-orange-50 text-xs font-medium text-primary dark:from-orange-950/40 dark:to-transparent">
                  Your image appears here
                </div>
              )}
              <div className="flex flex-col gap-2 p-4">
                <p className="text-xs font-semibold text-primary">{form.businessName || 'Your business'}</p>
                <p className="text-base font-semibold leading-tight">{form.title || 'Your advertisement title'}</p>
                <p className="line-clamp-4 whitespace-pre-line text-xs text-default-500">
                  {form.message || 'Your full advertisement description appears on the public page.'}
                </p>
                <div className="mt-1 flex flex-wrap gap-1.5 text-[11px] text-default-500">
                  {form.contactPhone && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-default-200 px-2 py-1">
                      <Phone className="h-3 w-3" /> Call
                    </span>
                  )}
                  {form.websiteUrl && (
                    <span className="inline-flex items-center gap-1 rounded-full border border-default-200 px-2 py-1">
                      <Globe className="h-3 w-3" /> Website
                    </span>
                  )}
                </div>
              </div>
            </div>
            <p className="mt-2 text-[11px] text-default-400">
              Anyone with the link can open this page without signing in. The final link is created when you save.
            </p>
          </div>

          {messageCount > 0 && (
            <p className="text-xs leading-relaxed text-default-500">
              Distribution is paced across your campaign window. Reach figures are targets, not guaranteed deliveries.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
