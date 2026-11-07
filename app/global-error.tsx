'use client';

import { useEffect } from 'react';

/**
 * Last-resort boundary. Next's route-level error.tsx files live inside the
 * protected layout, so a failure while rendering that shared layout (or the
 * client providers) would otherwise unmount the entire app and every later
 * navigation would render nothing until a manual reload.
 */
export default function GlobalError({ error, retry }: { error: unknown; retry: () => void }) {
  useEffect(() => {
    console.error('[quick-ads] root error', error);
  }, [error]);

  return (
    <html lang="en">
      <body style={{ margin: 0, fontFamily: 'system-ui, sans-serif', background: '#fafafa', color: '#18181b' }}>
        <main style={{ maxWidth: 480, margin: '12vh auto', padding: 24, textAlign: 'center' }}>
          <h1 style={{ fontSize: 22, letterSpacing: '-.02em' }}>Quick Ads could not load</h1>
          <p style={{ color: '#71717a', fontSize: 14, marginTop: 8 }}>
            {error instanceof Error && error.message
              ? error.message
              : 'Something went wrong while loading the application. Try again — your data is safe.'}
          </p>
          <div style={{ display: 'flex', gap: 8, justifyContent: 'center', marginTop: 20 }}>
            <button
              type="button"
              onClick={() => retry()}
              style={{ background: '#f2661b', color: '#fff', border: 0, borderRadius: 8, padding: '9px 14px', fontWeight: 600, cursor: 'pointer' }}
            >
              Try again
            </button>
            <a
              href="/app"
              style={{ background: '#fff', color: '#18181b', border: '1px solid #e4e4e7', borderRadius: 8, padding: '9px 14px', textDecoration: 'none' }}
            >
              Back to dashboard
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
