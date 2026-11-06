const MAX_MEDIA_BYTES = 100 * 1024 * 1024;

export async function downloadMedia(url) {
  if (!/^https?:\/\//i.test(url)) throw new Error('Media URL must use HTTP or HTTPS.');
  const response = await fetch(url, {
    redirect: 'follow',
    signal: AbortSignal.timeout(90_000),
    headers: { accept: 'image/*,video/*,application/octet-stream' },
  });
  if (!response.ok) {
    const error = new Error(`Media download failed with status ${response.status}.`);
    error.statusCode = response.status;
    throw error;
  }
  const declared = Number(response.headers.get('content-length'));
  if (Number.isFinite(declared) && declared > MAX_MEDIA_BYTES) {
    throw new Error('Media exceeds the 100 MB limit.');
  }
  const buffer = Buffer.from(await response.arrayBuffer());
  if (buffer.length === 0) throw new Error('Media file is empty.');
  if (buffer.length > MAX_MEDIA_BYTES) throw new Error('Media exceeds the 100 MB limit.');
  return {
    buffer,
    contentType: response.headers.get('content-type')?.split(';')[0] || '',
  };
}
