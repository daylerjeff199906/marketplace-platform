import clsx from 'clsx';
import Image from 'next/image';

/**
 * Marca «aquíya.»: los SVG viven en `public/brand/` de cada app (trazados puros, sin fuentes). Se usa el logo
 * principal sobre fondo claro y el invertido sobre fondo oscuro; el isotipo (el pin con tienda) para espacios reducidos.
 * Nunca se deforma, se recolorea ni se le agregan sombras (ver README del paquete de marca).
 */
const ASSETS = {
  principal: { src: '/brand/aquiya-logo-principal.svg', width: 530, height: 130 },
  invertido: { src: '/brand/aquiya-logo-invertido.svg', width: 530, height: 130 },
  isotipo: { src: '/brand/aquiya-isotipo.svg', width: 100, height: 122 },
} as const;

export type BrandVariant = keyof typeof ASSETS;

export function BrandLogo({
  variant = 'principal',
  name = 'AquíYa',
  className,
  priority = false,
}: {
  variant?: BrandVariant;
  /** Nombre accesible; el logo ya contiene el texto, por eso es el `alt`. */
  name?: string;
  /** Define el tamaño (por ejemplo `h-8`); el ancho sigue la proporción original. */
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
      className={clsx('block w-auto max-w-none select-none', className ?? 'h-8')}
    />
  );
}
