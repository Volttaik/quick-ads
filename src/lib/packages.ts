/**
 * The advertising catalogue. This is the single authoritative source for
 * package names, message quantities, prices and campaign windows; the
 * checkout, payment verification, compensation and reporting code all read
 * from here.
 *
 * Pricing rule: 100 messages cost ₦2,000, and every additional 100 messages
 * cost another ₦2,000. Adding a larger package is one row in TIER_DEFINITIONS:
 * its quantity and price are derived, never duplicated.
 *
 * An order snapshots the package it was created with, so changing a price
 * here never alters an existing campaign or a completed payment.
 */
export const CURRENCY = 'NGN';

/** Messages included in one pricing unit. */
export const MESSAGES_PER_UNIT = 100;

/** Price of one pricing unit, in naira. */
export const PRICE_PER_UNIT_NAIRA = 2000;

/**
 * Internal SMS page cost used for margin reporting, in kobo per page. The real
 * cost of each campaign is read from the provider response; this is only the
 * estimate used by the budget guard. Override with SMS_COST_PER_PAGE_KOBO when
 * the account's negotiated rate differs. It is never shown to advertisers.
 */
export const SMS_COST_PER_PAGE_KOBO = 649;

export type PackageCode =
  | 'starter'
  | 'basic'
  | 'standard'
  | 'growth'
  | 'plus'
  | 'advanced'
  | 'professional'
  | 'business'
  | 'premium'
  | 'enterprise';

/** Packages sold before the tiered catalogue. Kept for historical orders. */
export type LegacyPackageCode = 'small' | 'medium' | 'mega';

export type AdvertisingPackage = {
  code: PackageCode;
  name: string;
  /** Price in naira. */
  price: number;
  /** Messages included in this package. */
  messages: number;
  /**
   * Advertising reach target. Equals the message quantity; it is a target,
   * not a guaranteed view or delivery count.
   */
  targetReach: number;
  /** Distribution period. The campaign sends a daily slice across these days. */
  durationDays: number;
  summary: string;
  /** 1-based position in the catalogue, used by the package artwork. */
  tier: number;
};

export type CataloguePackage = Omit<AdvertisingPackage, 'code'> & {
  code: PackageCode | LegacyPackageCode;
};

type TierDefinition = {
  code: PackageCode;
  name: string;
};

/**
 * Order here is the package order shown to customers. Quantity and price are
 * derived from the position so a new larger package only needs a definition.
 */
const TIER_DEFINITIONS: readonly TierDefinition[] = [
  { code: 'starter', name: 'Starter' },
  { code: 'basic', name: 'Basic' },
  { code: 'standard', name: 'Standard' },
  { code: 'growth', name: 'Growth' },
  { code: 'plus', name: 'Plus' },
  { code: 'advanced', name: 'Advanced' },
  { code: 'professional', name: 'Professional' },
  { code: 'business', name: 'Business' },
  { code: 'premium', name: 'Premium' },
  { code: 'enterprise', name: 'Enterprise' },
] as const;

const SUMMARIES: Record<PackageCode, string> = {
  starter: 'A focused first campaign for one product, offer or announcement.',
  basic: 'A little more room for weekly offers and seasonal promotions.',
  standard: 'A steady local push with enough messages for a short promotion.',
  growth: 'Build momentum with a larger, longer-running campaign.',
  plus: 'Reach a wider local audience without stretching your budget.',
  advanced: 'For busy sellers running regular offers and restocks.',
  professional: 'A substantial campaign for established local businesses.',
  business: 'Sustained reach for multi-product or multi-location promotions.',
  premium: 'High-volume awareness for launches and peak trading periods.',
  enterprise: 'Our largest standard campaign for city-wide visibility.',
};

/** The single pricing formula used everywhere. */
export function priceForMessages(messages: number) {
  return Math.round((Math.max(0, messages) / MESSAGES_PER_UNIT) * PRICE_PER_UNIT_NAIRA);
}

/**
 * Campaign window derived from the quantity, so larger packages added later
 * automatically get a sensible schedule.
 */
export function durationDaysForMessages(messages: number) {
  if (messages <= 300) return 7;
  if (messages <= 700) return 14;
  return 30;
}

export const PACKAGES: readonly AdvertisingPackage[] = TIER_DEFINITIONS.map(
  (definition, index) => {
    const messages = (index + 1) * MESSAGES_PER_UNIT;
    return {
      ...definition,
      messages,
      targetReach: messages,
      price: priceForMessages(messages),
      durationDays: durationDaysForMessages(messages),
      summary: SUMMARIES[definition.code],
      tier: index + 1,
    };
  },
);

/** Current package codes, for request validation. */
export const PACKAGE_CODES = PACKAGES.map((item) => item.code) as [
  PackageCode,
  ...PackageCode[],
];

/**
 * The retired catalogue. Only used to read orders created before the tiered
 * packages existed; these are never offered for new purchases.
 */
const LEGACY_PACKAGES: readonly (CataloguePackage & { equivalent: PackageCode })[] = [
  {
    code: 'small',
    name: 'Small Campaign',
    price: 2000,
    messages: 100,
    targetReach: 100,
    durationDays: 7,
    summary: 'Retired package.',
    tier: 1,
    equivalent: 'starter',
  },
  {
    code: 'medium',
    name: 'Medium Campaign',
    price: 5000,
    messages: 500,
    targetReach: 500,
    durationDays: 14,
    summary: 'Retired package.',
    tier: 5,
    equivalent: 'plus',
  },
  {
    code: 'mega',
    name: 'Mega Campaign',
    price: 10000,
    messages: 1000,
    targetReach: 1000,
    durationDays: 30,
    summary: 'Retired package.',
    tier: 10,
    equivalent: 'enterprise',
  },
];

/** Looks up a current package only. */
export function getCurrentPackage(code: unknown): AdvertisingPackage | null {
  return PACKAGES.find((item) => item.code === code) ?? null;
}

/**
 * Looks up any package, including the retired catalogue, so historical orders
 * and compensation credits keep resolving after the price change.
 */
export function getPackage(code: unknown): CataloguePackage | null {
  const current = getCurrentPackage(code);
  if (current) return current;
  return LEGACY_PACKAGES.find((item) => item.code === code) ?? null;
}

/**
 * Resolves an order's package for an unpaid checkout. Retired packages are
 * mapped to their current equivalent so an unfinished old checkout is
 * repriced from the live catalogue instead of being charged an old price.
 */
export function resolvePackageForOrder(code: unknown): AdvertisingPackage | null {
  const current = getCurrentPackage(code);
  if (current) return current;
  const legacy = LEGACY_PACKAGES.find((item) => item.code === code);
  return legacy ? getCurrentPackage(legacy.equivalent) : null;
}

/** Maps any stored package code to a current one, or '' when unknown. */
export function normalizePackageCode(code: unknown): PackageCode | '' {
  return resolvePackageForOrder(code)?.code ?? '';
}

export function amountKobo(price: number) {
  return Math.round(price * 100);
}

export function packageSnapshot(item: CataloguePackage) {
  return {
    code: item.code,
    name: item.name,
    price: item.price,
    amountKobo: amountKobo(item.price),
    currency: CURRENCY,
    messages: item.messages,
    targetReach: item.targetReach,
    durationDays: item.durationDays,
  };
}

export function formatNaira(value: number) {
  return '₦' + Math.round(value || 0).toLocaleString('en-NG');
}

/** Formats a message quantity with thousands separators. */
export function formatMessages(value: number) {
  return Math.max(0, Math.round(value || 0)).toLocaleString('en-NG');
}

export function costPerPageKobo() {
  const configured = Number(process.env.SMS_COST_PER_PAGE_KOBO);
  return Number.isFinite(configured) && configured > 0 ? Math.round(configured) : SMS_COST_PER_PAGE_KOBO;
}
