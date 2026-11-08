import type { NextConfig } from 'next';

// Extra development origins (for example a hosted dev-server preview) are
// provided by the environment so no volatile hostname is committed.
const devOrigins = (process.env.ALLOWED_DEV_ORIGINS || '')
  .split(',')
  .map((origin) => origin.trim())
  .filter(Boolean);

const nextConfig: NextConfig = {
  serverExternalPackages: ['@libsql/client', 'bcryptjs'],
  ...(devOrigins.length ? { allowedDevOrigins: devOrigins } : {}),
  outputFileTracingIncludes: {
    '/*': ['./db/migrations/**/*'],
  },
  async rewrites() {
    return [
      // Readable public advertisement links begin with the advertiser handle
      // (/@mama-ada/ad/summer-special-offer). Rewriting them to a plain internal
      // route keeps that shareable URL while the App Router matches a normal
      // path, since a leading "@" is reserved for parallel route segments.
      { source: '/@:handle/ad/:slug', destination: '/ad/:handle/:slug' },
    ];
  },
  poweredByHeader: false,
};

export default nextConfig;
