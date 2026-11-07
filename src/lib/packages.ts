/**
 * Paid advertising packages. A purchase is one campaign — there is no
 * subscription, renewal or recurring billing.
 *
 * These values are the current catalogue. An order snapshots the package it
 * was created with, so changing a price here never alters an old campaign.
 */
export const CURRENCY = 'NGN';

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
    summary: 'For businesses that want wider exposure on WhatsApp.',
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
