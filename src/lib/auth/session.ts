import 'server-only';

import bcrypt from 'bcryptjs';
import { createHash, randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { all, newId, one, run } from '@/lib/db/client';
import { isAdminEmail } from '@/lib/auth/admin';
import type { Profile } from '@/lib/types';

export const SESSION_COOKIE = 'qa_session';
const SESSION_DAYS = 30;

type UserRow = {
  id: string;
  email: string;
  password_hash: string;
  name: string;
  username: string | null;
  business: string;
  whatsapp: string;
  phone: string;
  location: string;
  bio: string;
  avatar_key: string | null;
  created_at: string;
  updated_at: string;
};

export function normalizeEmail(email: string) {
  return email.trim().toLowerCase();
}

export function hashToken(token: string) {
  return createHash('sha256').update(token).digest('hex');
}

export async function hashPassword(password: string) {
  return bcrypt.hash(password, 12);
}

export async function verifyPassword(password: string, hash: string) {
  return bcrypt.compare(password, hash);
}

export function avatarUrl(key: string | null) {
  if (!key) return '';
  if (/^https?:\/\//.test(key)) return key;
  const base = process.env.R2_PUBLIC_URL?.replace(/\/$/, '');
  return base ? `${base}/${key}` : `/api/media/${key.split('/').map(encodeURIComponent).join('/')}`;
}

export function toProfile(row: UserRow): Profile {
  return {
    id: row.id,
    name: row.name,
    email: row.email,
    username: row.username || '',
    phone: row.phone,
    business: row.business,
    bio: row.bio,
    location: row.location,
    whatsapp: row.whatsapp,
    avatar: avatarUrl(row.avatar_key),
    isAdmin: isAdminEmail(row.email),
  };
}

export async function createSession(userId: string) {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  const expires = new Date(now.getTime() + SESSION_DAYS * 24 * 60 * 60 * 1000);
  await run(
    'INSERT INTO sessions (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
    [newId(), userId, hashToken(token), expires.toISOString(), now.toISOString()],
  );

  const jar = await cookies();
  jar.set(SESSION_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    expires,
  });
}

export async function destroySession() {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (token) {
    await run('DELETE FROM sessions WHERE token_hash = ?', [hashToken(token)]);
  }
  jar.delete(SESSION_COOKIE);
}

export async function getSessionUser(): Promise<Profile | null> {
  const jar = await cookies();
  const token = jar.get(SESSION_COOKIE)?.value;
  if (!token) return null;

  const row = await one<UserRow>(
    `SELECT u.* FROM sessions s
     JOIN users u ON u.id = s.user_id
     WHERE s.token_hash = ? AND s.expires_at > ?`,
    [hashToken(token), new Date().toISOString()],
  );
  return row ? toProfile(row) : null;
}

export async function findUserByEmail(email: string) {
  return one<UserRow>('SELECT * FROM users WHERE email = ?', [normalizeEmail(email)]);
}

export async function findUserById(id: string) {
  return one<UserRow>('SELECT * FROM users WHERE id = ?', [id]);
}

export async function findUserForPasswordReset(token: string) {
  return one<{ user_id: string; token_hash: string; expires_at: string; used_at: string | null }>(
    'SELECT user_id, token_hash, expires_at, used_at FROM password_reset_tokens WHERE token_hash = ?',
    [hashToken(token)],
  );
}

export async function listSessionsForUser(userId: string) {
  return all('SELECT id, created_at, expires_at FROM sessions WHERE user_id = ?', [userId]);
}

export async function purgeExpiredSessions() {
  await run('DELETE FROM sessions WHERE expires_at <= ?', [new Date().toISOString()]);
}

export async function createPasswordReset(userId: string) {
  const token = randomBytes(32).toString('base64url');
  const now = new Date();
  const expires = new Date(now.getTime() + 60 * 60 * 1000);
  await run(
    'INSERT INTO password_reset_tokens (id, user_id, token_hash, expires_at, created_at) VALUES (?, ?, ?, ?, ?)',
    [newId(), userId, hashToken(token), expires.toISOString(), now.toISOString()],
  );
  return { token, expires };
}
