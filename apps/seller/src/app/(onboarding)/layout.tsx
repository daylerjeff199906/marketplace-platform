import type { ReactNode } from 'react';
import { BrandLogo } from '@marketplace/ui';
import { LogoutLink } from '../../components/logout-link';
import { getConfig } from '../../lib/api';

export default async function OnboardingLayout({ children }: { children: ReactNode }) {
  const config = await getConfig();
  return (
    <div className="min-h-dvh">
      <header className="border-b border-cloud bg-snow">
        <div className="mx-auto flex h-16 max-w-[760px] items-center justify-between px-4">
          <span className="flex items-center gap-2.5">
            <BrandLogo name={config?.appName ?? 'dondeki'} className="h-7" />
            <span className="rounded-badge border border-cloud px-1.5 py-0.5 text-[11px] font-medium text-steel">
              Mi negocio
            </span>
          </span>
          <LogoutLink />
        </div>
      </header>
      <main id="contenido" className="mx-auto w-full max-w-[760px] px-4 py-10">
        {children}
      </main>
    </div>
  );
}
