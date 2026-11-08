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
  poweredByHeader: false,
};

export default nextConfig;
