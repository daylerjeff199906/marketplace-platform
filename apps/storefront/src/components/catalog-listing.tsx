import Link from 'next/link';
import { ApiError } from '@marketplace/api-client';
import {
  Alert,
  EmptyState,
  FilterClear,
  FilterInput,
  FilterSearch,
  FilterSelect,
  FilterSubmit,
  Pagination,
  buttonClasses,
} from '@marketplace/ui';
import { serverApi } from '../lib/api';
import { buildHref, listingParams } from '../lib/catalog';
import { ProductCard } from './product-card';

type Params = ReturnType<typeof listingParams>;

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
          className="mt-3 hidden space-y-2.5 rounded-card border border-cloud bg-snow p-4 peer-checked:block lg:mt-0 lg:block"
        >
          {showQuery ? (
            <FilterSearch
              label="Buscar productos"
              placeholder="Buscar productos"
              defaultValue={params.q}
              className="w-full"
            />
          ) : null}
          {result.facets.brands.length > 0 ? (
            <FilterSelect
              name="brand"
              label="Marca"
              defaultValue={params.brand}
              className="w-full"
              options={result.facets.brands.map((b) => ({
                value: b.slug,
                label: `${b.name} (${b.count})`,
              }))}
            />
          ) : null}
          {!fixed.merchant && result.facets.merchants.length > 0 ? (
            <FilterSelect
              name="merchant"
              label="Vendedor"
              defaultValue={params.merchant}
              className="w-full"
              options={result.facets.merchants.map((m) => ({
                value: m.slug,
                label: `${m.name} (${m.count})`,
              }))}
            />
          ) : null}
          <div className="grid grid-cols-2 gap-2">
            <FilterInput
              name="minPrice"
              label="Precio mínimo (S/)"
              prefix="Mín. S/"
              placeholder="0"
              inputMode="decimal"
              defaultValue={params.minPrice}
              className="w-full"
            />
            <FilterInput
              name="maxPrice"
              label="Precio máximo (S/)"
              prefix="Máx. S/"
              placeholder="0"
              inputMode="decimal"
              defaultValue={params.maxPrice}
              className="w-full"
            />
          </div>
          <FilterSelect
            name="sort"
            label="Ordenar por"
            hideEmpty
            defaultValue={params.sort ?? 'newest'}
            className="w-full"
            options={[
              { value: 'newest', label: 'Novedades' },
              { value: 'price_asc', label: 'Precio: menor a mayor' },
              { value: 'price_desc', label: 'Precio: mayor a menor' },
            ]}
          />
          <div className="flex gap-2">
            <FilterSubmit label="Aplicar" className="flex-1" />
            {hasFilters ? <FilterClear href={basePath} /> : null}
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
