import type { Client } from '@libsql/client';
import { slugify, usernameSlug } from '@/lib/slugs';

/**
 * One-time data migration paired with 019_public_ad_links_and_media.sql.
 *
 * SQL cannot express "shorten this name, strip punctuation, then de-duplicate
 * within the same advertiser", so the readable handles and slugs are generated
 * here in JavaScript. This runs inside the migration runner (never per
 * request), and the unique indexes are created only after every row has a
 * unique value — so a duplicate can never make the migration fail halfway.
 */

type Row = Record<string, unknown>;

function text(value: unknown) {
  return String(value ?? '').trim();
}

function emailLocalPart(email: unknown) {
  return text(email).split('@')[0] || '';
}

function nextCandidate(base: string, taken: Set<string>, maxBase: number, separator: string) {
  const trimmed = base.slice(0, maxBase).replace(new RegExp(`${separator}+$`), '');
  for (let attempt = 1; attempt <= 200; attempt += 1) {
    const candidate = attempt === 1 ? trimmed : `${trimmed}${separator}${attempt}`;
    if (!taken.has(candidate)) return candidate;
  }
  return `${trimmed.slice(0, maxBase - 7)}${separator}${Date.now().toString(36)}`;
}

export async function backfillPublicIds(client: Client) {
  // ------------------------------------------------------------- usernames --
  const userResult = await client.execute(
    'SELECT id, email, name, business, username FROM users ORDER BY created_at ASC, id ASC',
  );
  const users = userResult.rows as Row[];
  const takenUsernames = new Set(
    users.map((row) => text(row.username).toLowerCase()).filter(Boolean),
  );

  for (const row of users) {
    if (text(row.username)) continue;
    const username = nextCandidate(
      usernameSlug(row.business || row.name || emailLocalPart(row.email)),
      takenUsernames,
      24,
      '-',
    );
    takenUsernames.add(username);
    await client.execute({
      sql: 'UPDATE users SET username = ? WHERE id = ?',
      args: [username, text(row.id)],
    });
  }

  // ---------------------------------------------------------------- slugs --
  const adResult = await client.execute(
    'SELECT id, owner_id, title, slug FROM advertisements ORDER BY created_at ASC, id ASC',
  );
  const ads = adResult.rows as Row[];
  const takenSlugs = new Map<string, Set<string>>();
  for (const row of ads) {
    const owner = text(row.owner_id);
    const slug = text(row.slug);
    if (!slug) continue;
    const bucket = takenSlugs.get(owner) ?? new Set<string>();
    bucket.add(slug);
    takenSlugs.set(owner, bucket);
  }

  for (const row of ads) {
    if (text(row.slug)) continue;
    const owner = text(row.owner_id);
    const bucket = takenSlugs.get(owner) ?? new Set<string>();
    const slug = nextCandidate(slugify(row.title), bucket, 60, '-');
    bucket.add(slug);
    takenSlugs.set(owner, bucket);
    await client.execute({
      sql: 'UPDATE advertisements SET slug = ? WHERE id = ?',
      args: [slug, text(row.id)],
    });
  }

  // Uniqueness is enforced only once every row has a value.
  await client.execute(
    'CREATE UNIQUE INDEX IF NOT EXISTS users_username_idx ON users(username)',
  );
  await client.execute(
    'CREATE UNIQUE INDEX IF NOT EXISTS advertisements_owner_slug_idx ON advertisements(owner_id, slug)',
  );
}
