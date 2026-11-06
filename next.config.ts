import type { NextConfig } from 'next';

const nextConfig: NextConfig = {
  serverExternalPackages: ['@libsql/client', 'bcryptjs'],
  outputFileTracingIncludes: {
    '/*': ['./db/migrations/**/*'],
  },
  poweredByHeader: false,
};

export default nextConfig;
