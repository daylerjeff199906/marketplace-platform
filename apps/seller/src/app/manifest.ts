import type { MetadataRoute } from 'next';
import { getConfig } from '../lib/api';

/** Manifiesto web: permite instalar la app en el teléfono con el icono de la marca. */
export default async function manifest(): Promise<MetadataRoute.Manifest> {
  const name = (await getConfig())?.appName ?? 'dondeki';
  return {
    name: `${name} · Mi negocio`,
    short_name: 'Mi negocio',
    description: 'Panel para publicar tus productos y atender tus pedidos.',
    lang: 'es',
    start_url: '/dashboard',
    display: 'standalone',
    background_color: '#ffffff',
    theme_color: '#14532d',
    icons: [
      { src: '/icon.svg', type: 'image/svg+xml', sizes: 'any' },
      { src: '/icons/icon-192.png', type: 'image/png', sizes: '192x192' },
      { src: '/icons/icon-512.png', type: 'image/png', sizes: '512x512' },
    ],
  };
}
