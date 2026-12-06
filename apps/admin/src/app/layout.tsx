import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { TestModeBanner } from '@marketplace/ui';
import { getConfig } from '../lib/api';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const name = (await getConfig())?.appName ?? 'dondeki';
  return {
    title: { default: `${name} · Administración`, template: `%s · ${name} Admin` },
    applicationName: `${name} · Administración`,
    appleWebApp: { title: `${name} · Administración` },
    robots: { index: false, follow: false },
  };
}

export const viewport: Viewport = { themeColor: '#ffffff' };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const config = await getConfig();
  return (
    <html lang="es">
      <body>
        <TestModeBanner show={config?.testMode ?? false} />
        {children}
      </body>
    </html>
  );
}
