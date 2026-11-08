import 'server-only';

import { createClient, type Client, type InStatement, type Row, type Transaction } from '@libsql/client';
import { mkdirSync, readFileSync, readdirSync } from 'node:fs';
import path from 'node:path';
import { backfillPublicIds } from '@/lib/db/public-ids';

type DbArgs = Array<string | number | bigint | null | ArrayBuffer | Uint8Array | boolean | Date>;

type DbGlobal = {
  client?: Client;
  migration?: Promise<void>;
};

const dbGlobal = globalThis as typeof globalThis & { __quickAdsDb?: DbGlobal };
const state = (dbGlobal.__quickAdsDb ??= {});

/**
 * Migrations that need more than SQL (slug generation, de-duplication). They
 * are recorded in the same _migrations table, so each one runs exactly once.
 */
const CODE_MIGRATIONS: Array<{ id: string; run: (client: Client) => Promise<void> }> = [
  { id: '019_public_ad_links_and_media.code', run: backfillPublicIds },
];

function databaseUrl() {
  const configured = process.env.TURSO_DATABASE_URL?.trim();
  if (configured) return configured;

  if (process.env.NODE_ENV === 'production') {
    throw new Error('TURSO_DATABASE_URL must be configured in production.');
  }

  const dataDirectory = path.join(process.cwd(), '.data');
  mkdirSync(dataDirectory, { recursive: true });
  return `file:${path.join(dataDirectory, 'quick-ads.db')}`;
}

export function getDb(): Client {
  if (!state.client) {
    const url = databaseUrl();
    state.client = createClient({
      url,
      authToken: process.env.TURSO_AUTH_TOKEN || undefined,
    });
  }
  return state.client;
}

async function migrate() {
  const client = getDb();
  await client.execute(`
    CREATE TABLE IF NOT EXISTS _migrations (
      id TEXT PRIMARY KEY,
      applied_at TEXT NOT NULL
    )
  `);

  const applied = await client.execute('SELECT id FROM _migrations');
  const appliedIds = new Set(applied.rows.map((row) => String(row.id)));
  const directory = path.join(process.cwd(), 'db', 'migrations');
  const files = readdirSync(directory)
    .filter((file) => file.endsWith('.sql'))
    .sort();

  for (const file of files) {
    if (appliedIds.has(file)) continue;
    const sql = readFileSync(path.join(directory, file), 'utf8');
    await client.executeMultiple(sql);
    await client.execute({
      sql: 'INSERT OR IGNORE INTO _migrations (id, applied_at) VALUES (?, ?)',
      args: [file, new Date().toISOString()],
    });
  }

  for (const migration of CODE_MIGRATIONS) {
    if (appliedIds.has(migration.id)) continue;
    await migration.run(client);
    await client.execute({
      sql: 'INSERT OR IGNORE INTO _migrations (id, applied_at) VALUES (?, ?)',
      args: [migration.id, new Date().toISOString()],
    });
  }
}

export async function ensureDb() {
  if (!state.migration) {
    state.migration = migrate().catch((error) => {
      state.migration = undefined;
      throw error;
    });
  }
  await state.migration;
}

export async function all<T extends Record<string, unknown>>(
  sql: string,
  args: DbArgs = [],
): Promise<T[]> {
  await ensureDb();
  const result = await getDb().execute({ sql, args });
  return result.rows.map((row) => ({ ...row }) as unknown as T);
}

export async function one<T extends Record<string, unknown>>(
  sql: string,
  args: DbArgs = [],
): Promise<T | null> {
  const rows = await all<T>(sql, args);
  return rows[0] ?? null;
}

export async function run(sql: string, args: DbArgs = []) {
  await ensureDb();
  return getDb().execute({ sql, args });
}

export async function batch(statements: InStatement[]) {
  await ensureDb();
  return getDb().batch(statements, 'write');
}

export async function transaction<T>(fn: (tx: Transaction) => Promise<T>): Promise<T> {
  await ensureDb();
  const tx = await getDb().transaction('write');
  try {
    const value = await fn(tx);
    await tx.commit();
    return value;
  } catch (error) {
    await tx.rollback().catch(() => undefined);
    throw error;
  }
}

export function isoNow() {
  return new Date().toISOString();
}

export function newId() {
  return crypto.randomUUID();
}

export type DbRow = Row;
