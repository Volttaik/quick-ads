import 'server-only';

import { GetObjectCommand, PutObjectCommand, S3Client } from '@aws-sdk/client-s3';
import { getSignedUrl } from '@aws-sdk/s3-request-presigner';
import { ApiError } from '@/lib/api';
import { IMAGE_TYPES, MAX_IMAGE_BYTES, MAX_VIDEO_BYTES, VIDEO_TYPES } from '@/lib/constants';

let s3: S3Client | null = null;

function storageConfig() {
  const accountId = process.env.R2_ACCOUNT_ID;
  const accessKeyId = process.env.R2_ACCESS_KEY_ID;
  const secretAccessKey = process.env.R2_SECRET_ACCESS_KEY;
  const bucket = process.env.R2_BUCKET;
  if (!accountId || !accessKeyId || !secretAccessKey || !bucket) {
    throw new ApiError(503, 'Media storage is not configured. Set the Cloudflare R2 environment variables.');
  }
  return { accountId, accessKeyId, secretAccessKey, bucket };
}

function client() {
  if (!s3) {
    const config = storageConfig();
    s3 = new S3Client({
      region: 'auto',
      endpoint: `https://${config.accountId}.r2.cloudflarestorage.com`,
      credentials: {
        accessKeyId: config.accessKeyId,
        secretAccessKey: config.secretAccessKey,
      },
      forcePathStyle: true,
    });
  }
  return s3;
}

const extensionFor: Record<string, string> = {
  'image/jpeg': 'jpg',
  'image/png': 'png',
  'image/webp': 'webp',
  'video/mp4': 'mp4',
  'video/quicktime': 'mov',
  'video/webm': 'webm',
};

export function validateMedia(contentType: string, size: number, kind: 'image' | 'video') {
  if (kind === 'image') {
    if (!(IMAGE_TYPES as readonly string[]).includes(contentType)) {
      throw new ApiError(422, 'Use a JPEG, PNG or WebP image.');
    }
    if (size <= 0 || size > MAX_IMAGE_BYTES) {
      throw new ApiError(422, 'Images must be smaller than 10 MB.');
    }
  } else {
    if (!(VIDEO_TYPES as readonly string[]).includes(contentType)) {
      throw new ApiError(422, 'Use an MP4, MOV or WebM video.');
    }
    if (size <= 0 || size > MAX_VIDEO_BYTES) {
      throw new ApiError(422, 'Videos must be smaller than 100 MB.');
    }
  }
  return extensionFor[contentType];
}

export async function createUploadUrl(options: {
  userId: string;
  contentType: string;
  size: number;
  kind: 'image' | 'video';
  namespace?: 'ads' | 'avatars';
}) {
  validateMedia(options.contentType, options.size, options.kind);
  const config = storageConfig();
  const extension = extensionFor[options.contentType];
  const namespace = options.namespace || 'ads';
  const key = `${namespace}/${options.userId}/${crypto.randomUUID()}.${extension}`;
  const command = new PutObjectCommand({
    Bucket: config.bucket,
    Key: key,
    ContentType: options.contentType,
    ContentLength: options.size,
  });
  const uploadUrl = await getSignedUrl(client(), command, { expiresIn: 10 * 60 });
  return { key, uploadUrl, publicUrl: publicMediaUrl(key) };
}

export function publicMediaUrl(key: string | null | undefined) {
  if (!key) return '';
  const base = process.env.R2_PUBLIC_URL?.replace(/\/$/, '');
  if (base) return `${base}/${key.split('/').map(encodeURIComponent).join('/')}`;
  return `/api/media/${key.split('/').map(encodeURIComponent).join('/')}`;
}

export async function signedDownloadUrl(key: string) {
  const base = process.env.R2_PUBLIC_URL?.replace(/\/$/, '');
  if (base) return `${base}/${key.split('/').map(encodeURIComponent).join('/')}`;
  const config = storageConfig();
  return getSignedUrl(client(), new GetObjectCommand({ Bucket: config.bucket, Key: key }), {
    expiresIn: 60 * 60,
  });
}

export async function getObject(key: string) {
  const config = storageConfig();
  return client().send(new GetObjectCommand({ Bucket: config.bucket, Key: key }));
}

export function storageIsConfigured() {
  return Boolean(
    process.env.R2_ACCOUNT_ID &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY &&
      process.env.R2_BUCKET,
  );
}
