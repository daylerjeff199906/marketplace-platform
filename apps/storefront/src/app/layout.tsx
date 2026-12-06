import type { Metadata, Viewport } from 'next';
import type { ReactNode } from 'react';
import { TestModeBanner } from '@marketplace/ui';
import { SiteHeader } from '../components/site-header';
import { getCartCount, getConfig, getMe, serverApi, STOREFRONT_URL } from '../lib/api';
import type { CategoryNodeDto } from '@marketplace/contracts';
import './globals.css';

export async function generateMetadata(): Promise<Metadata> {
  const name = (await getConfig())?.appName ?? 'dondeki';
  const description = `${name}, muchas tiendas, un solo lugar: descubre productos de negocios locales y pídelos directo por WhatsApp.`;
  return {
    metadataBase: new URL(STOREFRONT_URL),
    applicationName: name,
    title: { default: name, template: `%s · ${name}` },
    description,
    openGraph: { type: 'website', siteName: name, locale: 'es_PE', title: name, description },
    twitter: { card: 'summary_large_image', title: name, description },
    appleWebApp: { title: name },
  };
}

/** Color de la barra del navegador en móviles: blanco, el fondo principal de la marca. */
export const viewport: Viewport = { themeColor: '#ffffff' };

export default async function RootLayout({ children }: { children: ReactNode }) {
  const [config, me, categories] = await Promise.all([
    getConfig(),
    getMe(),
    // Las categorías alimentan la barra de departamentos; si la API falla, la tienda sigue funcionando sin ellas.
    serverApi()
      .then((api) => api.public.categories(true))
      .catch((): CategoryNodeDto[] => []),
  ]);
  const online = (config?.salesMode ?? 'online') === 'online';
  const cartCount = me && online ? await getCartCount() : 0;
  return (
    <html lang="es">
      <body>
        <TestModeBanner show={config?.testMode ?? false} />
        <SiteHeader
          appName={config?.appName ?? 'dondeki'}
          me={me}
          cartCount={cartCount}
          showCart={online}
          categories={categories}
        />
        <main id="contenido">{children}</main>
        <footer className="mt-24 border-t border-cloud bg-snow">
          <div className="mx-auto flex max-w-9xl flex-wrap items-center justify-between gap-3 px-4 py-8 text-[13px] text-fog sm:px-6">
            <p>
              © {new Date().getFullYear()} {config?.appName ?? 'dondeki'} · Precios en soles (PEN)
            </p>
            <p>
              {config
                ? `Entorno: ${config.environment}`
                : 'No pudimos conectar con el servidor. Algunas secciones pueden no estar disponibles.'}
            </p>
          </div>
        </footer>
      </body>
    </html>
  );
}
