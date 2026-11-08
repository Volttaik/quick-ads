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
      // Public links use the readable /@username/ad/slug form. The app route
      // lives under /p so the @ segment stays out of the filesystem router.
      { source: '/@:username/ad/:slug', destination: '/p/:username/:slug' },
    ];
  },
  poweredByHeader: false,
};

export default nextConfig;
