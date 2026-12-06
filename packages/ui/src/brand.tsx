import clsx from 'clsx';
import Image from 'next/image';

/**
 * Marca «dondeki.»: los SVG viven en `public/brand/` de cada app (trazados puros, sin fuentes). Se usa el logo
 * principal sobre fondo claro y el invertido sobre fondo oscuro; el isotipo (la D con tienda) para espacios reducidos.
 * Nunca se deforma, se recolorea ni se le agregan sombras (ver README del paquete de marca).
 */
const ASSETS = {
  principal: { src: '/brand/dondeki-logo-principal.svg', width: 570, height: 108 },
  invertido: { src: '/brand/dondeki-logo-invertido.svg', width: 570, height: 108 },
  isotipo: { src: '/brand/dondeki-isotipo.svg', width: 100, height: 108 },
} as const;

export type BrandVariant = keyof typeof ASSETS;

export function BrandLogo({
  variant = 'principal',
  name = 'dondeki',
  className,
  priority = false,
}: {
  variant?: BrandVariant;
  /** Nombre accesible; el logo ya contiene el texto, por eso es el `alt`. */
  name?: string;
  /** Define el tamaño (por ejemplo `h-7`); el ancho sigue la proporción original. */
  className?: string;
  /** Precarga el logo cuando está en la primera vista (cabeceras). */
  priority?: boolean;
}) {
  const a = ASSETS[variant];
  return (
    // SVG vectorial propio: se sirve tal cual (`unoptimized`), el optimizador no aporta nada.
    <Image
      src={a.src}
      alt={name}
      width={a.width}
      height={a.height}
      unoptimized
      priority={priority}
      className={clsx('block w-auto max-w-none select-none', className ?? 'h-7')}
    />
  );
}
