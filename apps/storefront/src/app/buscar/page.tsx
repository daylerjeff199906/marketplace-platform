import type { Metadata } from 'next';
import { CatalogListing } from '../../components/catalog-listing';
import { listingParams } from '../../lib/catalog';

export const metadata: Metadata = {
  title: 'Buscar',
  robots: { index: false }, // las búsquedas internas no se indexan
};

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

export default async function SearchPage({ searchParams }: { searchParams: SearchParams }) {
  const params = listingParams(await searchParams);
  return (
    <div className="mx-auto max-w-[1200px] px-4 py-10 sm:px-6">
      <h1 className="text-[32px] font-semibold leading-tight">
        {params.q ? `Resultados para «${params.q}»` : 'Todos los productos'}
      </h1>
      <p className="mt-1 mb-8 text-steel">
        Solo se muestran productos con ofertas activas y stock disponible.
      </p>
      <CatalogListing basePath="/buscar" params={params} fixed={{}} />
    </div>
  );
}
