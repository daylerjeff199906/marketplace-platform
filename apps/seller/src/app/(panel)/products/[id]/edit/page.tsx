import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import { Alert, DataTable, EmptyState, PageHeader, StockBadge } from '@marketplace/ui';
import { ProductPreview } from '../../../../../components/product-preview';
import { DuplicateProduct } from '../../../../../components/duplicate-product';
import { ListingEditor } from '../../../../../components/listing-editor';
import { ProductContentEditor } from '../../../../../components/product-content-editor';
import { getConfig, requireMerchant, serverApi, STOREFRONT_URL } from '../../../../../lib/api';
import { attrs, flattenCategories } from '../../../../../lib/catalog';
import { publishTarget } from '../../../../../lib/publish';

export const metadata: Metadata = { title: 'Editar producto' };

type Props = { params: Promise<{ id: string }> };

export default async function EditListingPage({ params }: Props) {
  const { id } = await params;
  const { merchant } = await requireMerchant();
  const api = await serverApi();
  const config = await getConfig();
  let listing;
  try {
    listing = await api.seller.listing(id);
  } catch (e) {
    // 404 tanto si no existe como si pertenece a otro comercio: no se revela cuál.
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const [product, tree, brands, stock] = await Promise.all([
    api.seller.product(listing.product.id),
    api.public.categories(false),
    api.public.brands(),
    api.seller.inventory({ q: listing.sellerSku, pageSize: 50 }),
  ]);
  const rows = stock.data.filter((r) => r.listingId === listing.id);
  const canWrite =
    merchant.myPermissions.includes('catalog:write') && merchant.status === 'APPROVED';
  const pauseOnly =
    merchant.myPermissions.includes('catalog:write') && merchant.status === 'SUSPENDED';

  const offer = (
    <>
      <ListingEditor
        listing={listing}
        canWrite={canWrite || pauseOnly}
        directPublish={config?.catalogModeration === 'off'}
      />

      <section
        aria-labelledby="stock"
        className="space-y-3 rounded-panel border border-cloud bg-snow p-5"
      >
        <div className="flex flex-wrap items-center justify-between gap-2">
          <h2 id="stock" className="text-lg font-semibold">
            Inventario de esta oferta
          </h2>
          <Link
            href={`/inventory?q=${encodeURIComponent(listing.sellerSku)}`}
            className="text-sm underline underline-offset-2"
          >
            Ir a inventario
          </Link>
        </div>
        <DataTable
          caption="Existencias por almacén"
          rows={rows}
          rowKey={(r) => r.warehouseId}
          empty={
            <EmptyState
              title="Sin stock registrado"
              description={
                config?.salesMode === 'catalog'
                  ? 'El stock es opcional: la oferta se muestra aunque no cargues existencias.'
                  : 'Carga existencias desde Inventario para que la oferta sea visible.'
              }
            />
          }
          columns={[
            { key: 'wh', header: 'Almacén', cell: (r) => r.warehouseName },
            { key: 'oh', header: 'Físico', className: 'tabular-nums', cell: (r) => r.onHand },
            {
              key: 're',
              header: 'Reservado',
              className: 'tabular-nums',
              cell: (r) => r.reserved,
            },
            {
              key: 'av',
              header: 'Disponible',
              cell: (r) => <StockBadge available={r.available} />,
            },
          ]}
        />
      </section>
    </>
  );

  return (
    <>
      <PageHeader
        title={listing.product.name}
        description={`${attrs(listing.variantAttributes)} · SKU ${listing.sellerSku}`}
        breadcrumb={[{ label: 'Productos', href: '/products' }, { label: 'Editar' }]}
        actions={
          <span className="flex items-start gap-2">
            <ProductPreview
              productId={listing.product.id}
              productName={listing.product.name}
              slug={listing.product.slug}
              editHref={null}
              storefrontUrl={STOREFRONT_URL}
              label="Ver detalle"
              offer={{
                priceMinor: listing.priceMinor,
                status: listing.status,
                sellerSku: listing.sellerSku,
                variantAttributes: listing.variantAttributes,
                available: listing.stock.available,
                visible: listing.status === 'ACTIVE' && listing.blockers.length === 0,
              }}
            />
            <DuplicateProduct productId={listing.product.id} />
          </span>
        }
      />
      {merchant.status === 'SUSPENDED' ? (
        <Alert tone="warn" title="Comercio suspendido" className="mb-4">
          No puedes modificar productos{pauseOnly ? '; sí puedes pausar ofertas' : ''}. Tu stock
          sigue siendo operable.
        </Alert>
      ) : null}

      {product.editable ? (
        <ProductContentEditor
          offer={offer}
          directPublish={config?.catalogModeration === 'off'}
          publishedFromOffer={canWrite && publishTarget(listing.product, [listing]) !== null}
          initial={product}
          categories={flattenCategories(tree)}
          brands={brands.map((b) => ({ id: b.id, name: b.name }))}
        />
      ) : (
        <div className="grid items-start gap-6 xl:grid-cols-[minmax(0,1fr)_380px]">
          <div className="min-w-0 space-y-6">{offer}</div>
          <section className="space-y-3 rounded-panel border border-cloud bg-snow p-5">
            <h2 className="text-lg font-semibold">Ficha del producto (global)</h2>
            {listing.coverMediaId ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={`/api/v1/seller/media/${listing.coverMediaId}?size=medium`}
                alt={product.name}
                className="aspect-square w-full rounded-card border border-cloud bg-paper object-contain"
              />
            ) : null}
            <p className="text-steel">
              Esta ficha la administra <strong>{product.ownerMerchantName}</strong>. Como otro
              comercio ofrece el mismo artículo, solo puedes editar tu oferta (precio, SKU y stock).
              Si detectas un error en la ficha, repórtalo a soporte.
            </p>
            <p className="text-[13px] text-fog">
              {product.name} · {product.category.name}
              {product.brand ? ` · ${product.brand.name}` : ''}
            </p>
          </section>
        </div>
      )}
    </>
  );
}
