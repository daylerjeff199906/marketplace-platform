import Image from 'next/image';
import Link from 'next/link';
import { formatMinor, type PublicProductCardDto } from '@marketplace/contracts';
import { mediaUrl } from '../lib/catalog';

/** Tarjeta de producto: la imagen es la protagonista (sin contenedor), con marca, nombre y precio debajo. */
export function ProductCard({ product }: { product: PublicProductCardDto }) {
  return (
    <Link href={`/producto/${product.slug}`} className="group block">
      <div className="aspect-square overflow-hidden rounded-input bg-paper">
        {product.coverMediaId ? (
          <Image
            src={mediaUrl(product.coverMediaId)}
            alt={product.name}
            width={480}
            height={480}
            sizes="(min-width: 1024px) 280px, (min-width: 640px) 33vw, 50vw"
            className="size-full object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          />
        ) : (
          <div className="flex size-full items-center justify-center text-[13px] text-fog">
            Sin imagen
          </div>
        )}
      </div>
      <div className="pt-3">
        {product.brand ? <p className="text-[13px] text-fog">{product.brand}</p> : null}
        <p className="mt-0.5 line-clamp-2 font-medium group-hover:underline">{product.name}</p>
        <p className="mt-1.5 text-lg font-semibold tabular-nums">
          {product.offersCount > 1 ? (
            <span className="mr-1 text-[13px] font-normal text-fog">Desde</span>
          ) : null}
          {formatMinor(product.minPriceMinor)}
        </p>
        <p className="text-[13px] text-fog">
          {product.offersCount === 1 ? '1 oferta' : `${product.offersCount} ofertas`}
        </p>
      </div>
    </Link>
  );
}
