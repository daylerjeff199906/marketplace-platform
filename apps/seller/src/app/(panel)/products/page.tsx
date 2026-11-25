import type { Metadata } from 'next';
import Link from 'next/link';
import {
  LISTING_STATUS_LABELS,
  PRODUCT_STATUS_LABELS,
  type ListingDto,
  type ProductDto,
} from '@marketplace/contracts';
import {
  Alert,
  DataTable,
  EmptyState,
  ListingStatusBadge,
  PageHeader,
  Pagination,
  ProductStatusBadge,
  StockBadge,
  buttonClasses,
} from '@marketplace/ui';
import { buildHref, attrs, money, Thumb } from '../../../lib/catalog';
import { requireMerchant, serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Publicaciones' };

type SearchParams = Promise<{ view?: string; status?: string; q?: string; page?: string }>;

const selectClasses = 'block rounded-input border border-mist bg-snow px-3.5 py-2.5';

export default async function ProductsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const view = sp.view === 'products' ? 'products' : 'offers';
  const page = Math.max(1, Number(sp.page) || 1);
  const { merchant } = await requireMerchant();
  const canWrite = merchant.myPermissions.includes('catalog:write');
  const approved = merchant.status === 'APPROVED';
  const api = await serverApi();
  const filters = { view, status: sp.status, q: sp.q };
  const hasFilters = Boolean(sp.status || sp.q);

  const tabs = (
    <nav aria-label="Vista" className="mb-4 flex gap-2">
      {[
        ['offers', 'Mis ofertas'],
        ['products', 'Fichas de producto propias'],
      ].map(([key, label]) => (
        <Link
          key={key}
          href={buildHref('/products', { view: key })}
          aria-current={view === key ? 'page' : undefined}
          className={buttonClasses(view === key ? 'primary' : 'secondary', 'sm')}
        >
          {label}
        </Link>
      ))}
    </nav>
  );

  const header = (
    <PageHeader
      title="Publicaciones"
      description="Una ficha describe el artículo; tu oferta define el precio, el SKU y el stock con el que vendes."
      actions={
        canWrite && approved ? (
          <Link href="/products/new" className={buttonClasses('primary')}>
            Nueva publicación
          </Link>
        ) : undefined
      }
    />
  );

  const notApproved = !approved ? (
    <Alert tone="warn" title="Tu comercio no está activo" className="mb-4">
      {merchant.status === 'SUSPENDED'
        ? 'Mientras esté suspendido no puedes crear publicaciones nuevas; sí puedes pausar ofertas y mover stock.'
        : 'Podrás publicar cuando la plataforma apruebe tu comercio.'}
    </Alert>
  ) : null;

  const filterForm = (statusLabels: Record<string, string>) => (
    <form
      method="get"
      role="search"
      className="mb-4 flex flex-wrap items-end gap-3 rounded-panel border border-cloud bg-snow p-4"
    >
      <input type="hidden" name="view" value={view} />
      <div className="min-w-[220px] flex-1">
        <label htmlFor="q" className="mb-1 block text-sm font-medium">
          Buscar
        </label>
        <input
          id="q"
          name="q"
          defaultValue={sp.q ?? ''}
          placeholder={view === 'offers' ? 'SKU o nombre del producto' : 'Nombre de la ficha'}
          className={`${selectClasses} w-full`}
        />
      </div>
      <div>
        <label htmlFor="status" className="mb-1 block text-sm font-medium">
          Estado
        </label>
        <select id="status" name="status" defaultValue={sp.status ?? ''} className={selectClasses}>
          <option value="">Todos</option>
          {Object.entries(statusLabels).map(([k, label]) => (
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
        <Link href={buildHref('/products', { view })} className={buttonClasses('ghost')}>
          Limpiar
        </Link>
      ) : null}
    </form>
  );

  if (view === 'products') {
    const result = await api.seller.products({ page, pageSize: 20, status: sp.status, q: sp.q });
    return (
      <>
        {header}
        {notApproved}
        {tabs}
        {filterForm(PRODUCT_STATUS_LABELS)}
        <DataTable<ProductDto>
          caption="Fichas de producto propias"
          rows={result.data}
          rowKey={(p) => p.id}
          empty={
            <EmptyState
              title={hasFilters ? 'Ninguna ficha coincide' : 'Aún no creaste fichas de producto'}
              description="Una ficha nueva se crea desde «Nueva publicación»."
            />
          }
          columns={[
            {
              key: 'name',
              header: 'Ficha',
              cell: (p) => (
                <span className="flex items-center gap-3">
                  <Thumb mediaId={p.media[0]?.id ?? null} alt={p.name} />
                  <span className="min-w-0">
                    <span className="block truncate font-medium">{p.name}</span>
                    <span className="block text-[13px] text-fog">
                      {p.category.name} · {p.variants.length}{' '}
                      {p.variants.length === 1 ? 'variante' : 'variantes'} · {p.media.length}{' '}
                      {p.media.length === 1 ? 'imagen' : 'imágenes'}
                    </span>
                  </span>
                </span>
              ),
            },
            {
              key: 'status',
              header: 'Estado',
              cell: (p) => (
                <span className="block">
                  <ProductStatusBadge status={p.status} />
                  {p.status === 'REJECTED' && p.statusReason ? (
                    <span className="mt-1 block max-w-xs text-[13px] text-err-fg">
                      {p.statusReason}
                    </span>
                  ) : null}
                </span>
              ),
            },
            {
              key: 'actions',
              header: 'Acciones',
              cell: (p) =>
                canWrite && (p.status === 'DRAFT' || p.status === 'REJECTED') && approved ? (
                  <Link
                    href={`/products/new?productId=${p.id}`}
                    className={buttonClasses('secondary', 'sm')}
                  >
                    Continuar
                  </Link>
                ) : (
                  <span className="text-[13px] text-fog">—</span>
                ),
            },
          ]}
        />
        <Pagination
          page={result.meta.page}
          totalPages={result.meta.totalPages}
          total={result.meta.total}
          hrefFor={(p) => buildHref('/products', { ...filters, page: p })}
        />
      </>
    );
  }

  const result = await api.seller.listings({ page, pageSize: 20, status: sp.status, q: sp.q });
  return (
    <>
      {header}
      {notApproved}
      {tabs}
      {filterForm(LISTING_STATUS_LABELS)}
      <DataTable<ListingDto>
        caption="Mis ofertas"
        rows={result.data}
        rowKey={(l) => l.id}
        empty={
          <EmptyState
            title={hasFilters ? 'Ninguna oferta coincide con los filtros' : 'Aún no tienes ofertas'}
            description={
              hasFilters
                ? 'Prueba con otros criterios o limpia los filtros.'
                : 'Crea tu primera publicación: una ficha de producto, su precio y su stock.'
            }
            action={
              !hasFilters && canWrite && approved ? (
                <Link href="/products/new" className={buttonClasses('primary')}>
                  Nueva publicación
                </Link>
              ) : undefined
            }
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
                  <span className="block truncate font-medium">{l.product.name}</span>
                  <span className="block text-[13px] text-fog">
                    {attrs(l.variantAttributes)} · SKU {l.sellerSku}
                  </span>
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
                {l.status === 'REJECTED' && l.statusReason ? (
                  <span className="mt-1 block max-w-xs text-[13px] text-err-fg">
                    {l.statusReason}
                  </span>
                ) : null}
                {l.pausedByAdmin ? (
                  <span className="mt-1 block text-[13px] text-fog">Pausada por la plataforma</span>
                ) : null}
              </span>
            ),
          },
          {
            key: 'stock',
            header: 'Stock',
            cell: (l) => <StockBadge available={l.stock.available} />,
          },
          {
            key: 'actions',
            header: 'Acciones',
            cell: (l) => (
              <Link href={`/products/${l.id}/edit`} className={buttonClasses('secondary', 'sm')}>
                Gestionar
              </Link>
            ),
          },
        ]}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/products', { ...filters, page: p })}
      />
    </>
  );
}
