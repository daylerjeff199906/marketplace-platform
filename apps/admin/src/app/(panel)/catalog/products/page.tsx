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
  FilterBar,
  FilterSearch,
  FilterSelect,
  optionsFrom,
} from '@marketplace/ui';
import { buildHref, requireAdmin, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Productos' };

type SearchParams = Promise<{ status?: string; q?: string; page?: string }>;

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
      <FilterBar clearHref={hasFilters ? '/catalog/products' : undefined}>
        <FilterSearch placeholder="Buscar por nombre, comercio, SKU o GTIN" defaultValue={sp.q} />
        <FilterSelect
          name="status"
          label="Estado"
          defaultValue={sp.status}
          options={optionsFrom(PRODUCT_STATUS_LABELS)}
        />
      </FilterBar>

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
