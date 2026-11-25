import type { MetadataRoute } from 'next';
import { getConfig } from '../lib/api';

/** Manifiesto web: permite instalar la app en el teléfono con el icono de la marca. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const name = (await getConfig())?.appName ?? 'sumatia';
  return {
    name: name,
    short_name: name,
    description: 'Descubre productos de negocios locales y pídelos directo por WhatsApp.',
    lang: 'es',
    start_url: '/',
    display: 'standalone',
    background_color: '#f4f4f5',
    theme_color: '#f4f4f5',
    icons: [
      { src: '/icon.svg', type: 'image/svg+xml', sizes: 'any' },
      { src: '/icons/icon-192.png', type: 'image/png', sizes: '192x192' },
      { src: '/icons/icon-512.png', type: 'image/png', sizes: '512x512' },
    ],
  };
}
