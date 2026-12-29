import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import { Alert, DataTable, EmptyState, PageHeader, StockBadge } from '@marketplace/ui';
import { DuplicateProduct } from '../../../../../components/duplicate-product';
import { ListingEditor } from '../../../../../components/listing-editor';
import { ProductContentEditor } from '../../../../../components/product-content-editor';
import { getConfig, requireMerchant, serverApi } from '../../../../../lib/api';
import { attrs, flattenCategories, Thumb } from '../../../../../lib/catalog';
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

  return (
    <>
      <PageHeader
        title={listing.product.name}
        description={`${attrs(listing.variantAttributes)} · SKU ${listing.sellerSku}`}
        breadcrumb={[{ label: 'Productos', href: '/products' }, { label: 'Editar' }]}
        actions={
          <span className="flex items-center gap-3">
            <DuplicateProduct productId={listing.product.id} />
            <Thumb mediaId={listing.coverMediaId} alt={listing.product.name} size={56} />
          </span>
        }
      />
      {merchant.status === 'SUSPENDED' ? (
        <Alert tone="warn" title="Comercio suspendido" className="mb-4">
          No puedes modificar productos{pauseOnly ? '; sí puedes pausar ofertas' : ''}. Tu stock
          sigue siendo operable.
        </Alert>
      ) : null}

      <div className="space-y-6">
        <ListingEditor
          listing={listing}
          canWrite={canWrite || pauseOnly}
          directPublish={config?.catalogModeration === 'off'}
        />

        <section aria-labelledby="stock" className="space-y-3">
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

        {product.editable ? (
          <ProductContentEditor
            // Se vuelve a montar al cambiar de estado para no quedarse con el anterior.
            key={product.status}
            directPublish={config?.catalogModeration === 'off'}
            publishedFromOffer={canWrite && publishTarget(listing.product, [listing]) !== null}
            initial={product}
            categories={flattenCategories(tree)}
            brands={brands.map((b) => ({ id: b.id, name: b.name }))}
          />
        ) : (
          <section className="rounded-panel border border-cloud bg-snow p-5">
            <h2 className="text-lg font-semibold">Ficha del producto (global)</h2>
            <p className="mt-1 text-steel">
              Esta ficha la administra <strong>{product.ownerMerchantName}</strong>. Como otro
              comercio ofrece el mismo artículo, solo puedes editar tu oferta (precio, SKU y stock).
              Si detectas un error en la ficha, repórtalo a soporte.
            </p>
            <p className="mt-3 text-[13px] text-fog">
              {product.name} · {product.category.name}
              {product.brand ? ` · ${product.brand.name}` : ''}
            </p>
          </section>
        )}
      </div>
    </>
  );
}
