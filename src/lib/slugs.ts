/**
 * Readable URL identifiers.
 *
 * Advertisement links expose an advertiser handle and a slug instead of a
 * database id: /@mama-ada/ad/pepper-sauce-combo. These helpers only produce
 * lowercase ASCII words joined by single dashes, so a slug is safe in a path,
 * an SMS and a copied link without escaping.
 */

const MAX_SLUG_LENGTH = 70;
const MAX_USERNAME_LENGTH = 30;

function clean(value: unknown) {
  return String(value ?? '')
    .normalize('NFKD')
    // Strip combining accents so "Café" becomes "cafe" rather than losing the e.
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/['’`"]/g, '')
    .replace(/&/g, ' and ')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '');
}

/** Slug generated from an advertisement title. */
export function slugify(value: unknown, fallback = 'advertisement') {
  const slug = clean(value).slice(0, MAX_SLUG_LENGTH).replace(/-+$/g, '');
  return slug || fallback;
}

/** Handle generated from a business or advertiser name. */
export function usernameSlug(value: unknown, fallback = 'advertiser') {
  const handle = clean(value).slice(0, MAX_USERNAME_LENGTH).replace(/-+$/g, '');
  return handle || fallback;
}

/** Slug generated from the beginning of an advertisement title, for previews. */
export function previewSlug(title: unknown) {
  return slugify(title, 'your-advertisement');
}
