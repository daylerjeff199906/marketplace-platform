import type { Metadata } from 'next';
import Link from 'next/link';
import { Pencil } from 'lucide-react';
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
  FilterBar,
  FilterSearch,
  FilterSelect,
  optionsFrom,
} from '@marketplace/ui';
import { buildHref, attrs, money, Thumb } from '../../../lib/catalog';
import { ProductPreview } from '../../../components/product-preview';
import { PublishButton } from '../../../components/publish-button';
import { STOREFRONT_URL, getConfig, requireMerchant, serverApi } from '../../../lib/api';
import { publishTarget } from '../../../lib/publish';

export const metadata: Metadata = { title: 'Productos' };

type SearchParams = Promise<{ view?: string; status?: string; q?: string; page?: string }>;

export default async function ProductsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const view = sp.view === 'products' ? 'products' : 'offers';
  const page = Math.max(1, Number(sp.page) || 1);
  const { merchant } = await requireMerchant();
  const canWrite = merchant.myPermissions.includes('catalog:write');
  const approved = merchant.status === 'APPROVED';
  const api = await serverApi();
  const directPublish = (await getConfig())?.catalogModeration === 'off';
  const canPublish = canWrite && approved;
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
      title="Productos"
      description="Una ficha describe el artículo; tu oferta define el precio, el SKU y el stock con el que vendes."
      actions={
        canWrite && approved ? (
          <Link href="/products/new" className={buttonClasses('primary')}>
            Nuevo producto
          </Link>
        ) : undefined
      }
    />
  );

  const notApproved = !approved ? (
    <Alert tone="warn" title="Tu comercio no está activo" className="mb-4">
      {merchant.status === 'SUSPENDED'
        ? 'Mientras esté suspendido no puedes crear productos nuevos; sí puedes pausar ofertas y mover stock.'
        : 'Podrás publicar cuando la plataforma apruebe tu comercio.'}
    </Alert>
  ) : null;

  const filterForm = (statusLabels: Record<string, string>) => (
    <FilterBar
      hidden={{ view }}
      clearHref={hasFilters ? buildHref('/products', { view }) : undefined}
    >
      <FilterSearch
        placeholder={
          view === 'offers'
            ? 'Buscar por SKU o nombre del producto'
            : 'Buscar por nombre de la ficha'
        }
        defaultValue={sp.q}
      />
      <FilterSelect
        name="status"
        label="Estado"
        defaultValue={sp.status}
        options={optionsFrom(statusLabels)}
      />
    </FilterBar>
  );

  if (view === 'products') {
    const [result, ownListings] = await Promise.all([
      api.seller.products({ page, pageSize: 20, status: sp.status, q: sp.q }),
      api.seller.listings({ pageSize: 100 }),
    ]);
    // La edición vive en la ficha de la oferta: se abre por la primera oferta de la ficha;
    // un borrador o rechazado sin ofertas continúa en el asistente.
    const listingByVariant = new Map(ownListings.data.map((l) => [l.variantId, l.id]));
    const editHref = (p: ProductDto): string | null => {
      const listingId = p.variants.map((v) => listingByVariant.get(v.id)).find(Boolean);
      if (listingId) return `/products/${listingId}/edit`;
      return canWrite && approved && (p.status === 'DRAFT' || p.status === 'REJECTED')
        ? `/products/new?productId=${p.id}`
        : null;
    };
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
          rowHref={editHref}
          empty={
            <EmptyState
              title={hasFilters ? 'Ninguna ficha coincide' : 'Aún no creaste fichas de producto'}
              description="Una ficha nueva se crea desde «Nuevo producto»."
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
              interactive: true,
              cell: (p) => {
                const href = editHref(p);
                const listings = ownListings.data.filter((l) =>
                  p.variants.some((v) => v.id === l.variantId),
                );
                const listing = listings[0];
                const target = canPublish
                  ? publishTarget({ id: p.id, status: p.status, editable: true }, listings)
                  : null;
                return (
                  <span className="flex items-center gap-2">
                    {target ? (
                      <PublishButton
                        target={target}
                        productName={p.name}
                        directPublish={directPublish}
                      />
                    ) : null}
                    <ProductPreview
                      productId={p.id}
                      productName={p.name}
                      slug={p.slug}
                      editHref={href}
                      storefrontUrl={STOREFRONT_URL}
                      offer={
                        listing
                          ? {
                              priceMinor: listing.priceMinor,
                              status: listing.status,
                              sellerSku: listing.sellerSku,
                              variantAttributes: listing.variantAttributes,
                              available: listing.stock.available,
                              visible: listing.status === 'ACTIVE' && listing.blockers.length === 0,
                            }
                          : null
                      }
                    />
                    {href ? (
                      <Link
                        href={href}
                        aria-label={`${href.includes('/edit') ? 'Editar' : 'Continuar'} ${p.name}`}
                        title={href.includes('/edit') ? 'Editar' : 'Continuar'}
                        className={buttonClasses('secondary', 'sm')}
                      >
                        <Pencil className="size-4" aria-hidden="true" />
                      </Link>
                    ) : null}
                  </span>
                );
              },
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
        rowHref={(l) => `/products/${l.id}/edit`}
        empty={
          <EmptyState
            title={hasFilters ? 'Ninguna oferta coincide con los filtros' : 'Aún no tienes ofertas'}
            description={
              hasFilters
                ? 'Prueba con otros criterios o limpia los filtros.'
                : 'Crea tu primer producto: una ficha de producto, su precio y su stock.'
            }
            action={
              !hasFilters && canWrite && approved ? (
                <Link href="/products/new" className={buttonClasses('primary')}>
                  Nuevo producto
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
            interactive: true,
            cell: (l) => {
              const target = canPublish ? publishTarget(l.product, [l]) : null;
              return (
                <span className="flex items-center gap-2">
                  {target ? (
                    <PublishButton
                      target={target}
                      productName={l.product.name}
                      directPublish={directPublish}
                    />
                  ) : null}
                  <ProductPreview
                    productId={l.product.id}
                    productName={l.product.name}
                    slug={l.product.slug}
                    editHref={`/products/${l.id}/edit`}
                    storefrontUrl={STOREFRONT_URL}
                    offer={{
                      priceMinor: l.priceMinor,
                      status: l.status,
                      sellerSku: l.sellerSku,
                      variantAttributes: l.variantAttributes,
                      available: l.stock.available,
                      visible: l.status === 'ACTIVE' && l.blockers.length === 0,
                    }}
                  />
                  <Link
                    href={`/products/${l.id}/edit`}
                    aria-label={`Editar ${l.product.name}`}
                    title="Editar"
                    className={buttonClasses('secondary', 'sm')}
                  >
                    <Pencil className="size-4" aria-hidden="true" />
                  </Link>
                </span>
              );
            },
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
