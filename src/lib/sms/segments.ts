/**
 * SMS character counting and segmentation.
 *
 * BulkSMS Nigeria bills per page: 160 GSM-7 characters for a single page and
 * 153 for each page of a multipart message, or 70/67 for Unicode. Extension
 * characters in the GSM-7 table consume two septets. When the text contains
 * characters outside GSM-7 we send `unicode: true`, so this count matches what
 * the provider actually bills instead of silently stripping emoji.
 */

const GSM_BASIC =
  "@£$¥èéùìòÇ\nØø\rÅåΔ_ΦΓΛΩΠΨΣΘΞÆæßÉ !\"#¤%&'()*+,-./0123456789:;<=>?¡ABCDEFGHIJKLMNOPQRSTUVWXYZÄÖÑÜ§¿abcdefghijklmnopqrstuvwxyzäöñüà";

const GSM_EXTENSION = '^{}\\[~]|€';

const GSM_BASIC_SET = new Set([...GSM_BASIC]);
const GSM_EXTENSION_SET = new Set([...GSM_EXTENSION]);

/** Characters we can safely fold into GSM-7 without changing the meaning. */
const GSM_EQUIVALENTS: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201A': "'",
  '\u201B': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u201E': '"',
  '\u2013': '-',
  '\u2014': '-',
  '\u2015': '-',
  '\u2026': '...',
  '\u00A0': ' ',
  '\u200B': '',
};

export type SmsEncoding = 'gsm7' | 'unicode';

/** BulkSMS bills per page; a campaign message may never exceed two pages. */
export const SMS_MAX_PAGES = 2;

/** Two-page capacity: 160 + 153 GSM-7 septets. */
export const SMS_MAX_GSM_CHARACTERS = 306;

/** Two-page capacity: 70 + 67 Unicode characters (emoji, non-GSM scripts). */
export const SMS_MAX_UNICODE_CHARACTERS = 134;

export type SmsSegments = {
  encoding: SmsEncoding;
  /** Septets/characters used, including extension-character cost. */
  length: number;
  pages: number;
  /** Characters still available on the current page. */
  remaining: number;
  /** True when the text cannot be represented in GSM-7. */
  unicode: boolean;
};

function gsmLength(value: string) {
  let length = 0;
  for (const char of value) {
    if (GSM_BASIC_SET.has(char)) length += 1;
    else if (GSM_EXTENSION_SET.has(char)) length += 2;
    else return null;
  }
  return length;
}

function unicodeLength(value: string) {
  // Surrogate pairs (emoji) are two UTF-16 code units; the provider counts
  // emoji as two characters, which matches this.
  return value.length;
}

function foldToGsm(value: string) {
  return [...value].map((char) => GSM_EQUIVALENTS[char] ?? char).join('');
}

export function measureSms(value: string): SmsSegments {
  // Measurement must match the text actually submitted: typographic quotes and
  // dashes are folded to their GSM-7 equivalents before counting.
  const text = foldToGsm(String(value ?? ''));
  const gsm = gsmLength(text);
  if (gsm !== null) {
    const pages = gsm <= 160 ? 1 : Math.ceil(gsm / 153);
    const capacity = pages === 1 ? 160 : pages * 153;
    return {
      encoding: 'gsm7',
      length: gsm,
      pages,
      remaining: Math.max(0, capacity - gsm),
      unicode: false,
    };
  }
  const length = unicodeLength(text);
  const pages = length <= 70 ? 1 : Math.ceil(length / 67);
  const capacity = pages === 1 ? 70 : pages * 67;
  return {
    encoding: 'unicode',
    length,
    pages,
    remaining: Math.max(0, capacity - length),
    unicode: true,
  };
}

/**
 * Produces the exact text that will be sent. Only typographic punctuation is
 * folded; no advertising copy is ever truncated. Emoji and other non-GSM
 * characters are preserved by switching the whole message to Unicode.
 */
export function prepareSmsText(value: string) {
  const original = String(value ?? '');
  const folded = foldToGsm(original);
  if (gsmLength(folded) !== null) {
    return { text: folded, segments: measureSms(folded) };
  }
  return { text: original, segments: measureSms(original) };
}

function truncate(value: string, max: number) {
  const text = String(value || '').trim();
  return text.length > max ? `${text.slice(0, Math.max(0, max - 1)).trimEnd()}…` : text;
}

/**
 * Renders the short SMS introduction. The advertisement itself lives on the
 * public landing page; the SMS introduces the advertiser, links to their
 * website when they supplied one, and always carries the advertisement link.
 *
 * Images and videos are never attached to an SMS. Copy is kept as short as the
 * required parts allow, because every extra page is a separate charge; the
 * preview shows the exact page count before checkout.
 */
export function composeAdvertisementSms(input: {
  businessName?: string;
  adUrl: string;
  /** Advertiser website, included only when one was provided. */
  websiteUrl?: string;
  /** The advertiser's own SMS copy. Empty keeps the built-in introduction. */
  smsMessage?: string;
  /** Kept for callers that still pass the old fields; not used in the text. */
  title?: string;
  message?: string;
  contactPhone?: string;
  senderId?: string;
}) {
  const name = truncate(input.businessName || 'Quick Ads', 32) || 'Quick Ads';
  const url = String(input.adUrl || '').trim();
  const website = smsWebsite(input.websiteUrl);
  const custom = String(input.smsMessage || '').trim();
  // The advertiser's copy is the body; the sender name and the advertisement
  // link are always appended so every message identifies itself and links to
  // the full advertisement. No reply-based opt-out is advertised: the sender
  // ID is one-way, so a recipient's reply never reaches us.
  const introduction = custom
    ? `${name}: ${custom}`
    : `Hi! We're ${name}. We'd love you to check out our latest offer.`;
  const site = website ? ` Visit our website: ${website}.` : '';
  return `${introduction}${site} See our ad: ${url}`;
}

/** Shortens a stored website to a clean absolute URL, or drops it entirely. */
function smsWebsite(value: unknown) {
  const raw = String(value || '').trim();
  if (!raw) return '';
  try {
    const url = new URL(/^https?:\/\//i.test(raw) ? raw : `https://${raw}`);
    if (url.protocol !== 'http:' && url.protocol !== 'https:') return '';
    const path = url.pathname === '/' ? '' : url.pathname.replace(/\/$/, '');
    return `${url.protocol}//${url.host}${path}`;
  } catch {
    return '';
  }
}
