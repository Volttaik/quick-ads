import 'server-only';

import {
  DeleteObjectCommand,
  GetObjectCommand,
  HeadObjectCommand,
  PutObjectCommand,
  S3Client,
} from '@aws-sdk/client-s3';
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
  const type = String(contentType || '').toLowerCase().split(';')[0].trim();
  if (kind === 'image') {
    if (!(IMAGE_TYPES as readonly string[]).includes(type)) {
      throw new ApiError(422, 'Use a JPEG, PNG or WebP image.');
    }
    if (size <= 0 || size > MAX_IMAGE_BYTES) {
      throw new ApiError(422, 'Images must be smaller than 10 MB.');
    }
  } else {
    if (!(VIDEO_TYPES as readonly string[]).includes(type)) {
      throw new ApiError(422, 'Use an MP4, MOV or WebM video.');
    }
    if (size <= 0 || size > MAX_VIDEO_BYTES) {
      throw new ApiError(422, 'Each video must be 50 MB or smaller.');
    }
  }
  const extension = extensionFor[type];
  if (!extension) throw new ApiError(422, 'That file type is not supported.');
  return extension;
}

export async function createUploadUrl(options: {
  userId: string;
  contentType: string;
  size: number;
  kind: 'image' | 'video';
  namespace?: 'ads' | 'avatars';
}) {
  const extension = validateMedia(options.contentType, options.size, options.kind);
  const config = storageConfig();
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

export async function getObject(key: string, range?: string) {
  const config = storageConfig();
  return client().send(new GetObjectCommand({ Bucket: config.bucket, Key: key, Range: range }));
}

export async function deleteObject(key: string) {
  if (!storageIsConfigured()) return;
  try {
    const config = storageConfig();
    await client().send(new DeleteObjectCommand({ Bucket: config.bucket, Key: key }));
  } catch (error) {
    // Removing a creative must never fail the customer's request. The upload
    // ledger still lets an operator find and purge the leftover object.
    console.error('[quick-ads] could not delete media object', error);
  }
}

export function storageIsConfigured() {
  return Boolean(
    process.env.R2_ACCOUNT_ID &&
      process.env.R2_ACCESS_KEY_ID &&
      process.env.R2_SECRET_ACCESS_KEY &&
      process.env.R2_BUCKET,
  );
}

/**
 * Identifies a file from its leading bytes. Extensions and browser-supplied
 * MIME types are claims; the stored object is what gets served, so it is
 * checked before a creative is attached to an advertisement.
 */
function sniffMediaType(bytes: Uint8Array): 'image' | 'video' | '' {
  const ascii = (start: number, length: number) =>
    String.fromCharCode(...Array.from(bytes.slice(start, start + length)));

  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return 'image';
  if (
    bytes[0] === 0x89 && bytes[1] === 0x50 && bytes[2] === 0x4e && bytes[3] === 0x47 &&
    bytes[4] === 0x0d && bytes[5] === 0x0a && bytes[6] === 0x1a && bytes[7] === 0x0a
  ) {
    return 'image';
  }
  if (ascii(0, 4) === 'RIFF' && ascii(8, 4) === 'WEBP') return 'image';
  if (bytes[0] === 0x1a && bytes[1] === 0x45 && bytes[2] === 0xdf && bytes[3] === 0xa3) return 'video';
  if (ascii(4, 4) === 'ftyp') return 'video';
  return '';
}

/**
 * Confirms that a presigned upload really exists, has the size the client
 * claimed, and contains the kind of media it was authorised for. Runs before a
 * creative is attached, so the database can never point at a missing object or
 * serve a disguised file. Best-effort when storage is unconfigured (local dev).
 */
export async function verifyUpload(input: {
  key: string;
  kind: 'image' | 'video';
  size: number;
}) {
  if (!storageIsConfigured()) return;
  const config = storageConfig();
  let head;
  try {
    head = await client().send(new HeadObjectCommand({ Bucket: config.bucket, Key: input.key }));
  } catch {
    throw new ApiError(422, 'One of the uploaded files was not found in storage. Please upload it again.');
  }
  const storedSize = Number(head.ContentLength) || 0;
  if (storedSize <= 0 || Math.abs(storedSize - input.size) > 1) {
    throw new ApiError(422, 'An uploaded file did not match the size that was authorised. Please upload it again.');
  }
  const headObject = await client().send(
    new GetObjectCommand({ Bucket: config.bucket, Key: input.key, Range: 'bytes=0-31' }),
  );
  const body = headObject.Body as { transformToByteArray?: () => Promise<Uint8Array> } | undefined;
  const bytes = body?.transformToByteArray ? await body.transformToByteArray() : new Uint8Array();
  const detected = sniffMediaType(bytes);
  if (detected !== input.kind) {
    throw new ApiError(
      422,
      input.kind === 'image'
        ? 'One of the uploaded files is not a valid JPEG, PNG or WebP image.'
        : 'One of the uploaded videos is not a valid MP4, MOV or WebM file.',
    );
  }
}
