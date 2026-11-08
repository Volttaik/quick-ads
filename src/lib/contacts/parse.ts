/**
 * Parsing for the contact-file fallback (VCF / CSV).
 *
 * This runs in the browser on a file the advertiser chose. Nothing is read
 * without that choice, and only names and phone numbers are extracted.
 */

export type ParsedContact = { name: string; phone: string };

const MAX_TEXT_BYTES = 5 * 1024 * 1024;

/** vCard text, including folded lines and quoted-printable escapes. */
export function parseVcf(text: string): ParsedContact[] {
  const unfolded = text.replace(/\r\n/g, '\n').replace(/\n[ \t]/g, '');
  const contacts: ParsedContact[] = [];

  for (const block of unfolded.split(/BEGIN:VCARD/i).slice(1)) {
    const body = block.split(/END:VCARD/i)[0] || '';
    let name = '';
    const phones: string[] = [];

    for (const line of body.split('\n')) {
      const trimmed = line.trim();
      if (!trimmed) continue;
      const separator = trimmed.indexOf(':');
      if (separator === -1) continue;
      const rawKey = trimmed.slice(0, separator);
      const value = trimmed.slice(separator + 1).replace(/\\,/g, ',').replace(/\\;/g, ';').trim();
      if (!value) continue;
      const key = rawKey.split(';')[0].toUpperCase();
      if (key === 'FN' && !name) {
        name = value;
      } else if (key === 'N' && !name) {
        // Family;Given;Additional;Prefix;Suffix
        const parts = value.split(';').map((part) => part.trim()).filter(Boolean);
        name = [parts[1], parts[0]].filter(Boolean).join(' ');
      } else if (key === 'TEL') {
        phones.push(value);
      }
    }

    for (const phone of phones) {
      contacts.push({ name: name.slice(0, 120), phone });
    }
    if (!phones.length) contacts.push({ name: name.slice(0, 120), phone: '' });
  }
  return contacts;
}

function splitRows(text: string) {
  const lines = text
    .replace(/\r\n?/g, '\n')
    .split('\n')
    .map((line) => line.trim())
    .filter(Boolean);
  if (!lines.length) return [];
  const delimiter = lines[0].includes('\t') ? '\t' : lines[0].includes(';') ? ';' : ',';
  return lines.map((line) => line.split(delimiter).map((cell) => cell.replace(/^"|"$/g, '').trim()));
}

/** CSV with an optional header row; phone and name columns are detected. */
export function parseCsv(text: string): ParsedContact[] {
  const rows = splitRows(text);
  if (!rows.length) return [];

  const header = rows[0].map((cell) => cell.toLowerCase());
  const hasHeader = header.some((cell) => /^(phone|tel|telephone|number|mobile)/.test(cell));
  let phoneIndex = hasHeader
    ? header.findIndex((cell) => /^(phone|tel|telephone|number|mobile)/.test(cell))
    : -1;
  let nameIndex = hasHeader ? header.findIndex((cell) => /^(name|full ?name|contact)/.test(cell)) : -1;

  if (!hasHeader) {
    // Without a header, pick the column that looks most like phone numbers.
    const sample = rows.slice(0, 10);
    const scores = (rows[0] || []).map((_, index) =>
      sample.reduce((total, row) => total + (/^[+\d\s()-]{7,}$/.test(row[index] || '') ? 1 : 0), 0),
    );
    phoneIndex = scores.indexOf(Math.max(...scores));
    nameIndex = phoneIndex === 0 ? 1 : 0;
  }

  return rows.slice(hasHeader ? 1 : 0).map((row) => ({
    name: nameIndex >= 0 ? (row[nameIndex] || '').slice(0, 120) : '',
    phone: phoneIndex >= 0 ? row[phoneIndex] || '' : '',
  }));
}

/** Chooses a parser from the file extension and refuses oversized files. */
export function parseContactFile(text: string, filename: string): ParsedContact[] {
  if (text.length > MAX_TEXT_BYTES) {
    throw new Error('That file is too large. Import fewer contacts at a time.');
  }
  const lower = filename.toLowerCase();
  if (lower.endsWith('.vcf') || lower.endsWith('.vcard')) return parseVcf(text);
  return parseCsv(text);
}
