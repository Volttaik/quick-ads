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
 * public landing page; the SMS only introduces the advertiser and links to it.
 *
 * The advertiser's name is always used when available. Copy is never silently
 * lost: the full title, description, image and contact details are on the
 * landing page, while this text stays deliberately compact enough to fit one
 * page for most business names. The preview shows the exact page count.
 */
export function composeAdvertisementSms(input: {
  businessName?: string;
  adUrl: string;
  /** Kept for callers that still pass the old fields; not used in the text. */
  title?: string;
  message?: string;
  websiteUrl?: string;
  contactPhone?: string;
  senderId?: string;
}) {
  const name = truncate(input.businessName || 'Quick Ads', 32) || 'Quick Ads';
  const url = String(input.adUrl || '').trim();
  const website = String(input.websiteUrl || '').trim();
  const websiteLink = website
    ? (/^https?:\/\//i.test(website) ? website : `https://${website}`)
    : '';
  // Promotional SMS must always carry the public advertisement link and an
  // opt-out instruction. The full creative lives on the linked page.
  return `Hi! We're ${name}. We'd love you to see our latest offer.${websiteLink ? ` Visit our website: ${websiteLink}.` : ''} See our advertisement here: ${url} Reply STOP to opt out`;
}
