import type { Metadata } from 'next';
import Link from 'next/link';
import {
  LISTING_STATUS_LABELS,
  PlatformPermission,
  type AdminListingRowDto,
} from '@marketplace/contracts';
import {
  DataTable,
  EmptyState,
  ListingStatusBadge,
  MerchantStatusBadge,
  PageHeader,
  Pagination,
  buttonClasses,
} from '@marketplace/ui';
import { ModerationActions } from '../../../../../components/moderation-actions';
import { buildHref, can, requireAdmin, serverApi } from '../../../../../lib/api';
import { attrs, money, Thumb } from '../../../../../lib/catalog';

export const metadata: Metadata = { title: 'Moderación de ofertas' };

type SearchParams = Promise<{ status?: string; q?: string; page?: string }>;

const selectClasses = 'block rounded-input border border-mist bg-snow px-3.5 py-2.5';

function availableActions(l: AdminListingRowDto): string[] {
  if (l.status === 'PENDING_REVIEW') return ['approve', 'reject'];
  if (l.status === 'ACTIVE') return ['pause'];
  if (l.status === 'PAUSED') return ['resume'];
  return [];
}

export default async function ListingModerationPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireAdmin();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  // La cola muestra por defecto lo pendiente de revisión.
  const status = sp.status === undefined ? 'PENDING_REVIEW' : sp.status;
  const filters = { status: sp.status === undefined ? undefined : sp.status, q: sp.q };
  const result = await (
    await serverApi()
  ).admin.catalogListings({
    ...(status ? { status } : {}),
    ...(sp.q ? { q: sp.q } : {}),
    page,
    pageSize: 20,
  });
  const canModerate = can(me, PlatformPermission.CATALOG_MODERATE);

  return (
    <>
      <PageHeader
        title="Moderación de ofertas"
        description="Cada oferta es de un comercio concreto. Aprobar una oferta no aprueba la ficha del producto: la ficha se modera en Productos."
        breadcrumb={[{ label: 'Catálogo' }, { label: 'Moderación de ofertas' }]}
        actions={
          <Link
            href="/catalog/products?status=PENDING_REVIEW"
            className={buttonClasses('secondary')}
          >
            Fichas pendientes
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
            placeholder="Producto, comercio o SKU"
            className={`${selectClasses} w-full`}
          />
        </div>
        <div>
          <label htmlFor="status" className="mb-1 block text-sm font-medium">
            Estado
          </label>
          <select id="status" name="status" defaultValue={status} className={selectClasses}>
            <option value="">Todos</option>
            {Object.entries(LISTING_STATUS_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={buttonClasses('primary')}>
          Filtrar
        </button>
      </form>

      <DataTable<AdminListingRowDto>
        caption="Ofertas de comercios"
        rows={result.data}
        rowKey={(l) => l.id}
        empty={
          <EmptyState
            title={
              status === 'PENDING_REVIEW'
                ? 'No hay ofertas pendientes de revisión'
                : 'Ninguna oferta coincide con los filtros'
            }
            description="Cuando un vendedor envíe una oferta a moderación aparecerá aquí."
          />
        }
        columns={[
          {
            key: 'product',
            header: 'Producto',
            cell: (l) => (
              <span className="flex items-center gap-3">
                <Thumb mediaId={l.coverMediaId} alt={l.product.name} />
                <span className="min-w-0">
                  <Link
                    href={`/catalog/products/${l.product.id}`}
                    className="block truncate font-medium underline-offset-2 hover:underline"
                  >
                    {l.product.name}
                  </Link>
                  <span className="block text-[13px] text-fog">
                    {attrs(l.variantAttributes)} · SKU {l.sellerSku}
                  </span>
                </span>
              </span>
            ),
          },
          {
            key: 'merchant',
            header: 'Comercio',
            cell: (l) => (
              <span className="block">
                {l.merchant.name}
                <span className="mt-1 block">
                  <MerchantStatusBadge status={l.merchant.status} />
                </span>
              </span>
            ),
          },
          {
            key: 'price',
            header: 'Precio',
            className: 'tabular-nums',
            cell: (l) => money(l.priceMinor),
          },
          {
            key: 'status',
            header: 'Estado',
            cell: (l) => (
              <span className="block">
                <ListingStatusBadge status={l.status} />
                {l.product.status !== 'APPROVED' ? (
                  <span className="mt-1 block text-[13px] text-warn-fg">Ficha no aprobada</span>
                ) : null}
                {l.statusReason ? (
                  <span className="mt-1 block max-w-xs text-[13px] text-fog">{l.statusReason}</span>
                ) : null}
              </span>
            ),
          },
          { key: 'stock', header: 'Stock', className: 'tabular-nums', cell: (l) => l.available },
          {
            key: 'actions',
            header: 'Acciones',
            cell: (l) =>
              canModerate ? (
                <ModerationActions kind="listing" id={l.id} actions={availableActions(l)} compact />
              ) : (
                <span className="text-[13px] text-fog">Solo lectura</span>
              ),
          },
        ]}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) =>
          buildHref('/catalog/listings/moderation', {
            ...filters,
            status: sp.status === undefined ? 'PENDING_REVIEW' : sp.status,
            page: p,
          })
        }
      />
    </>
  );
}
