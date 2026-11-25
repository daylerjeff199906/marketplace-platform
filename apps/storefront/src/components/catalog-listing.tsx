import Link from 'next/link';
import { ApiError } from '@marketplace/api-client';
import { Alert, EmptyState, Pagination, buttonClasses } from '@marketplace/ui';
import { serverApi } from '../lib/api';
import { buildHref, listingParams } from '../lib/catalog';
import { ProductCard } from './product-card';

type Params = ReturnType<typeof listingParams>;

const selectClasses = 'block w-full rounded-input border border-mist bg-snow px-3.5 py-2.5';

/**
 * Listado público con filtros server-side (precio, marca, vendedor, orden) y paginación por enlaces.
 * `fixed` aplica filtros de la ruta (categoría o tienda) que no se muestran como controles.
 */
export async function CatalogListing({
  basePath,
  params,
  fixed,
  showQuery = true,
}: {
  basePath: string;
  params: Params;
  fixed: { category?: string; merchant?: string };
  showQuery?: boolean;
}) {
  const api = await serverApi();
  let result;
  try {
    result = await api.public.products({
      ...(params.q ? { q: params.q } : {}),
      ...(fixed.category ? { category: fixed.category } : {}),
      ...(params.brand ? { brand: params.brand } : {}),
      ...((fixed.merchant ?? params.merchant)
        ? { merchant: (fixed.merchant ?? params.merchant)! }
        : {}),
      ...(params.minPrice ? { minPrice: params.minPrice } : {}),
      ...(params.maxPrice ? { maxPrice: params.maxPrice } : {}),
      ...(params.sort ? { sort: params.sort } : {}),
      page: params.page,
      pageSize: 12,
    });
  } catch (e) {
    if (e instanceof ApiError && e.status === 400) {
      return (
        <Alert tone="warn" title="Filtros no válidos">
          Revisa los valores ingresados.{' '}
          <Link className="underline" href={basePath}>
            Limpiar filtros
          </Link>
        </Alert>
      );
    }
    return (
      <Alert tone="err" title="No pudimos cargar el catálogo">
        Intenta recargar la página en unos minutos.
      </Alert>
    );
  }

  const active = {
    q: params.q,
    brand: params.brand,
    merchant: params.merchant,
    minPrice: params.minPrice,
    maxPrice: params.maxPrice,
    sort: params.sort,
  };
  const hasFilters = Boolean(
    params.q || params.brand || params.merchant || params.minPrice || params.maxPrice,
  );

  return (
    <div className="grid gap-6 lg:grid-cols-[260px_1fr] lg:gap-8">
      <div className="h-fit">
        {/* En móvil los filtros se pliegan (casilla + label, sin JavaScript); en escritorio siempre visibles. */}
        <input
          id="filters-toggle"
          type="checkbox"
          className="peer sr-only"
          defaultChecked={hasFilters}
          aria-label="Mostrar u ocultar filtros"
        />
        <label
          htmlFor="filters-toggle"
          className={`${buttonClasses('secondary', 'md', 'w-full lg:hidden')} peer-focus-visible:outline peer-focus-visible:outline-2 peer-focus-visible:outline-offset-2 peer-focus-visible:outline-obsidian`}
        >
          Filtros y orden{hasFilters ? ' (activos)' : ''}
        </label>
        <form
          method="get"
          role="search"
          aria-label="Filtros"
          className="mt-3 hidden space-y-4 rounded-[12px] border border-cloud bg-snow p-5 peer-checked:block lg:mt-0 lg:block"
        >
          {showQuery ? (
            <div>
              <label htmlFor="f-q" className="mb-1 block text-sm font-medium">
                Buscar
              </label>
              <input
                id="f-q"
                name="q"
                type="search"
                defaultValue={params.q ?? ''}
                className={selectClasses}
              />
            </div>
          ) : null}
          {result.facets.brands.length > 0 ? (
            <div>
              <label htmlFor="f-brand" className="mb-1 block text-sm font-medium">
                Marca
              </label>
              <select
                id="f-brand"
                name="brand"
                defaultValue={params.brand ?? ''}
                className={selectClasses}
              >
                <option value="">Todas</option>
                {result.facets.brands.map((b) => (
                  <option key={b.slug} value={b.slug}>
                    {b.name} ({b.count})
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          {!fixed.merchant && result.facets.merchants.length > 0 ? (
            <div>
              <label htmlFor="f-merchant" className="mb-1 block text-sm font-medium">
                Vendedor
              </label>
              <select
                id="f-merchant"
                name="merchant"
                defaultValue={params.merchant ?? ''}
                className={selectClasses}
              >
                <option value="">Todos</option>
                {result.facets.merchants.map((m) => (
                  <option key={m.slug} value={m.slug}>
                    {m.name} ({m.count})
                  </option>
                ))}
              </select>
            </div>
          ) : null}
          <fieldset>
            <legend className="mb-1 text-sm font-medium">Precio (S/)</legend>
            <div className="flex items-center gap-2">
              <label className="sr-only" htmlFor="f-min">
                Precio mínimo
              </label>
              <input
                id="f-min"
                name="minPrice"
                inputMode="decimal"
                placeholder="Mín."
                defaultValue={params.minPrice ?? ''}
                className={selectClasses}
              />
              <span aria-hidden="true">–</span>
              <label className="sr-only" htmlFor="f-max">
                Precio máximo
              </label>
              <input
                id="f-max"
                name="maxPrice"
                inputMode="decimal"
                placeholder="Máx."
                defaultValue={params.maxPrice ?? ''}
                className={selectClasses}
              />
            </div>
          </fieldset>
          <div>
            <label htmlFor="f-sort" className="mb-1 block text-sm font-medium">
              Ordenar por
            </label>
            <select
              id="f-sort"
              name="sort"
              defaultValue={params.sort ?? 'newest'}
              className={selectClasses}
            >
              <option value="newest">Novedades</option>
              <option value="price_asc">Precio: menor a mayor</option>
              <option value="price_desc">Precio: mayor a menor</option>
            </select>
          </div>
          <div className="flex gap-2">
            <button type="submit" className={buttonClasses('primary', 'md', 'flex-1')}>
              Aplicar
            </button>
            {hasFilters ? (
              <Link href={basePath} className={buttonClasses('ghost')}>
                Limpiar
              </Link>
            ) : null}
          </div>
          <p className="text-[12px] text-fog">
            Precios y disponibilidad se actualizan en cada visita. El envío se calcula al pagar.
          </p>
        </form>
      </div>

      <div>
        {result.data.length === 0 ? (
          <EmptyState
            title={
              hasFilters
                ? 'No encontramos productos con esos filtros'
                : 'Aún no hay productos publicados'
            }
            description={
              hasFilters
                ? 'Prueba con otros términos, amplía el rango de precios o limpia los filtros.'
                : 'Cuando los vendedores aprobados publiquen ofertas con stock aparecerán aquí.'
            }
            action={
              hasFilters ? (
                <Link href={basePath} className={buttonClasses('secondary')}>
                  Limpiar filtros
                </Link>
              ) : undefined
            }
          />
        ) : (
          <ul className="grid grid-cols-2 gap-4 md:grid-cols-3">
            {result.data.map((p) => (
              <li key={p.slug}>
                <ProductCard product={p} />
              </li>
            ))}
          </ul>
        )}
        <Pagination
          page={result.meta.page}
          totalPages={result.meta.totalPages}
          total={result.meta.total}
          hrefFor={(page) => buildHref(basePath, { ...active, page })}
        />
      </div>
    </div>
  );
}
