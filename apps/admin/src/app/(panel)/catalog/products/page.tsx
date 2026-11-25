import type { Metadata } from 'next';
import Link from 'next/link';
import { PRODUCT_STATUS_LABELS, type AdminProductRowDto } from '@marketplace/contracts';
import {
  DataTable,
  EmptyState,
  PageHeader,
  Pagination,
  ProductStatusBadge,
  buttonClasses,
} from '@marketplace/ui';
import { buildHref, requireAdmin, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Productos' };

type SearchParams = Promise<{ status?: string; q?: string; page?: string }>;

const selectClasses = 'block rounded-input border border-mist bg-snow px-3.5 py-2.5';

export default async function CatalogProductsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  await requireAdmin();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const filters = { status: sp.status, q: sp.q };
  const result = await (
    await serverApi()
  ).admin.catalogProducts({ ...filters, page, pageSize: 20 });
  const hasFilters = Boolean(sp.status || sp.q);

  return (
    <>
      <PageHeader
        title="Productos"
        description="Fichas globales del catálogo. Una ficha describe el artículo; las ofertas (precio y stock) pertenecen a cada comercio y se moderan aparte."
        breadcrumb={[{ label: 'Catálogo' }, { label: 'Productos' }]}
        actions={
          <Link href="/catalog/listings/moderation" className={buttonClasses('secondary')}>
            Moderación de ofertas
          </Link>
        }
      />
      <form
        method="get"
        role="search"
        className="mb-4 flex flex-wrap items-end gap-3 rounded-panel border border-cloud bg-snow p-4"
      >
        <div className="min-w-[220px] flex-1">
          <label htmlFor="q" className="mb-1 block text-sm font-medium">
            Buscar
          </label>
          <input
            id="q"
            name="q"
            defaultValue={sp.q ?? ''}
            placeholder="Nombre, comercio, SKU o GTIN"
            className={`${selectClasses} w-full`}
          />
        </div>
        <div>
          <label htmlFor="status" className="mb-1 block text-sm font-medium">
            Estado
          </label>
          <select
            id="status"
            name="status"
            defaultValue={sp.status ?? ''}
            className={selectClasses}
          >
            <option value="">Todos</option>
            {Object.entries(PRODUCT_STATUS_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={buttonClasses('primary')}>
          Filtrar
        </button>
        {hasFilters ? (
          <Link href="/catalog/products" className={buttonClasses('ghost')}>
            Limpiar
          </Link>
        ) : null}
      </form>

      <DataTable<AdminProductRowDto>
        caption="Fichas de producto"
        rows={result.data}
        rowKey={(p) => p.id}
        empty={
          <EmptyState
            title={
              hasFilters
                ? 'Ninguna ficha coincide con los filtros'
                : 'Aún no hay fichas de producto'
            }
            description={
              hasFilters
                ? 'Prueba con otros criterios o limpia los filtros.'
                : 'Las fichas aparecerán cuando los vendedores aprobados las propongan.'
            }
          />
        }
        columns={[
          {
            key: 'name',
            header: 'Ficha',
            cell: (p) => (
              <Link
                href={`/catalog/products/${p.id}`}
                className="font-medium underline-offset-2 hover:underline"
              >
                {p.name}
              </Link>
            ),
          },
          { key: 'owner', header: 'Propone', cell: (p) => p.ownerMerchantName },
          {
            key: 'cat',
            header: 'Categoría',
            cell: (p) => (
              <span>
                {p.category}
                {p.brand ? <span className="block text-[13px] text-fog">{p.brand}</span> : null}
              </span>
            ),
          },
          {
            key: 'status',
            header: 'Estado',
            cell: (p) => <ProductStatusBadge status={p.status} />,
          },
          {
            key: 'counts',
            header: 'Variantes / ofertas / imágenes',
            className: 'tabular-nums',
            cell: (p) => `${p.variantsCount} / ${p.listingsCount} / ${p.imagesCount}`,
          },
          {
            key: 'date',
            header: 'Enviada',
            cell: (p) =>
              p.submittedAt ? new Date(p.submittedAt).toLocaleDateString('es-PE') : '—',
          },
        ]}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/catalog/products', { ...filters, page: p })}
      />
    </>
  );
}
