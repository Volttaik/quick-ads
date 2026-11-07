/**
 * Nigerian phone-number normalization for SMS delivery.
 *
 * The database stores international format with digits only (234XXXXXXXXXX),
 * which is what BulkSMS Nigeria expects in the `to` field. Display code adds
 * the + and spacing back; nothing else in the system should hand-roll this.
 */

export type PhoneValidation =
  | { valid: true; phone: string; display: string }
  | { valid: false; reason: 'missing' | 'invalid' | 'unsupported' };

/** Nigerian mobile national significant number: 10 digits starting 7/8/9. */
const NIGERIAN_MOBILE = /^[789]\d{9}$/;

export function digitsOnly(value: unknown) {
  return String(value ?? '').replace(/\D/g, '');
}

/**
 * Accepts 0803..., +234803..., 234803..., 803... and 00234....
 * Returns null for anything that is not a deliverable Nigerian mobile number.
 */
export function normalizePhone(value: unknown): string | null {
  let digits = digitsOnly(value);
  if (!digits) return null;
  if (digits.startsWith('00')) digits = digits.slice(2);
  if (digits.startsWith('234')) {
    const national = digits.slice(3);
    return NIGERIAN_MOBILE.test(national) ? `234${national}` : null;
  }
  if (digits.startsWith('0')) {
    const national = digits.slice(1);
    return NIGERIAN_MOBILE.test(national) ? `234${national}` : null;
  }
  if (digits.length === 10) {
    return NIGERIAN_MOBILE.test(digits) ? `234${digits}` : null;
  }
  return null;
}

export function validatePhone(value: unknown): PhoneValidation {
  const raw = String(value ?? '').trim();
  if (!raw) return { valid: false, reason: 'missing' };
  const phone = normalizePhone(raw);
  if (!phone) {
    const digits = digitsOnly(raw);
    // A recognizable but non-Nigerian number is reported separately so the
    // UI can say "unsupported destination" instead of "invalid".
    return { valid: false, reason: digits.length > 5 ? 'unsupported' : 'invalid' };
  }
  return { valid: true, phone, display: displayPhone(phone) };
}

export function displayPhone(value: unknown) {
  const phone = normalizePhone(value);
  if (!phone) return String(value ?? '');
  const national = phone.slice(3);
  return `+234 ${national.slice(0, 3)} ${national.slice(3, 6)} ${national.slice(6)}`;
}

/** Masks a number for customer-facing lists: +234 803 *** 4567. */
export function maskPhone(value: unknown) {
  const phone = normalizePhone(value);
  if (!phone) return 'Hidden number';
  const national = phone.slice(3);
  return `+234 ${national.slice(0, 3)} *** ${national.slice(6)}`;
}

export function samePhone(a: unknown, b: unknown) {
  const left = normalizePhone(a);
  return Boolean(left) && left === normalizePhone(b);
}
