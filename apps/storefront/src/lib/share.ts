import type { Metadata } from 'next';

/** Imagen de la marca para las páginas sin foto propia (1200 × 630). */
const BRAND_IMAGE = { url: '/opengraph-image.png', width: 1200, height: 630 };

/**
 * Título, descripción e imagen de una página al compartirla (Facebook, WhatsApp, X…). Next reemplaza `openGraph` y
 * `twitter` enteros en cada página, así que aquí van completos.
 */
export function shareMetadata({
  appName,
  title,
  description,
  path,
  image,
  card = 'summary_large_image',
}: {
  appName: string;
  title: string;
  description: string;
  path: string;
  image?: { url: string; width?: number; height?: number };
  card?: 'summary' | 'summary_large_image';
}): Metadata {
  const text = description.replace(/\s+/g, ' ').trim().slice(0, 160);
  const full = `${title} · ${appName}`;
  const images = [{ ...(image ?? BRAND_IMAGE), alt: full }];
  return {
    title,
    description: text,
    alternates: { canonical: path },
    openGraph: {
      type: 'website',
      siteName: appName,
      locale: 'es_PE',
      url: path,
      title: full,
      description: text,
      images,
    },
    twitter: { card, title: full, description: text, images },
  };
}
