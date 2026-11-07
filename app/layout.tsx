import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import Providers from './providers';
import '@/index.css';

export const metadata: Metadata = {
  title: 'Quick Ads — Get your products seen',
  description: 'Submit advertisements to Quick Ads for distribution through its centrally operated WhatsApp advertising service.',
  icons: {
    icon: '/logo.png',
    apple: '/logo.png',
  },
};

const themeScript = `
  try {
    if (localStorage.getItem('qa-theme') === 'dark') document.documentElement.classList.add('dark');
  } catch {}
`;

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        <script dangerouslySetInnerHTML={{ __html: themeScript }} />
      </head>
      <body>
        <Providers>{children}</Providers>
      </body>
    </html>
  );
}
