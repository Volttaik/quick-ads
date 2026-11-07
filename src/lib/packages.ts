/**
 * Paid advertising packages. A purchase is one campaign — there is no
 * subscription, renewal or recurring billing.
 *
 * These values are the current catalogue. An order snapshots the package it
 * was created with, so changing a price here never alters an old campaign.
 */
export const CURRENCY = 'NGN';

/**
 * Internal SMS page cost used for margin reporting, in kobo per page. The real
 * cost of each campaign is read from the provider response; this is only the
 * estimate used by the budget guard. Override with SMS_COST_PER_PAGE_KOBO when
 * the account's negotiated rate differs. It is never shown to advertisers.
 */
export const SMS_COST_PER_PAGE_KOBO = 649;

export type PackageCode = 'small' | 'medium' | 'mega';

export type AdvertisingPackage = {
  code: PackageCode;
  name: string;
  /** Price in naira. */
  price: number;
  /** Advertised reach target, not a guaranteed view count. */
  targetReach: number;
  /** Distribution period. The campaign sends a daily slice across these days. */
  durationDays: number;
  summary: string;
};

export const PACKAGES: readonly AdvertisingPackage[] = [
  {
    code: 'small',
    name: 'Small Campaign',
    price: 2000,
    targetReach: 100,
    durationDays: 7,
    summary: 'For smaller promotional campaigns that need a focused push.',
  },
  {
    code: 'medium',
    name: 'Medium Campaign',
    price: 5000,
    targetReach: 500,
    durationDays: 14,
    summary: 'For businesses that want wider SMS exposure across Nigeria.',
  },
  {
    code: 'mega',
    name: 'Mega Campaign',
    price: 10000,
    targetReach: 1000,
    durationDays: 30,
    summary: 'For larger launches and promotions that need maximum reach.',
  },
] as const;

export function getPackage(code: unknown): AdvertisingPackage | null {
  return PACKAGES.find((item) => item.code === code) ?? null;
}

export function amountKobo(price: number) {
  return Math.round(price * 100);
}

export function packageSnapshot(item: AdvertisingPackage) {
  return {
    code: item.code,
    name: item.name,
    price: item.price,
    amountKobo: amountKobo(item.price),
    currency: CURRENCY,
    targetReach: item.targetReach,
    durationDays: item.durationDays,
  };
}

export function formatNaira(value: number) {
  return '₦' + Math.round(value || 0).toLocaleString('en-NG');
}

export function costPerPageKobo() {
  const configured = Number(process.env.SMS_COST_PER_PAGE_KOBO);
  return Number.isFinite(configured) && configured > 0 ? Math.round(configured) : SMS_COST_PER_PAGE_KOBO;
}
