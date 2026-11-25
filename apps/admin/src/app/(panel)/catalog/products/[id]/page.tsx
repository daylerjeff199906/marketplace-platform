import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import { PlatformPermission, type AdminListingRowDto } from '@marketplace/contracts';
import {
  Alert,
  Card,
  DataTable,
  EmptyState,
  ListingStatusBadge,
  PageHeader,
  ProductStatusBadge,
} from '@marketplace/ui';
import { ModerationActions } from '../../../../../components/moderation-actions';
import { can, requireAdmin, serverApi } from '../../../../../lib/api';
import { attrs, money, Thumb } from '../../../../../lib/catalog';

export const metadata: Metadata = { title: 'Ficha de producto' };

type Props = { params: Promise<{ id: string }> };

export default async function CatalogProductDetail({ params }: Props) {
  const { id } = await params;
  const me = await requireAdmin();
  let product;
  try {
    product = await (await serverApi()).admin.catalogProduct(id);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const canModerate = can(me, PlatformPermission.CATALOG_MODERATE);

  return (
    <>
      <PageHeader
        title={product.name}
        description={`Propuesta por ${product.ownerMerchantName} · ${product.category.name}${product.brand ? ` · ${product.brand.name}` : ''}`}
        breadcrumb={[
          { label: 'Catálogo' },
          { label: 'Productos', href: '/catalog/products' },
          { label: product.name },
        ]}
        actions={<ProductStatusBadge status={product.status} />}
      />

      {product.status === 'REJECTED' && product.statusReason ? (
        <Alert tone="err" title="Ficha rechazada" className="mb-4">
          {product.statusReason}
        </Alert>
      ) : null}
      {product.status === 'PENDING_REVIEW' ? (
        <Alert tone="warn" title="Pendiente de moderación" className="mb-4">
          Revisa el contenido y las imágenes antes de aprobar. Una ficha aprobada es pública y
          reutilizable por otros comercios.
        </Alert>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <Card>
            <h2 className="text-lg font-semibold">Descripción</h2>
            <p className="mt-2 whitespace-pre-line text-steel">{product.description}</p>
          </Card>
          <section aria-labelledby="imgs">
            <h2 id="imgs" className="mb-3 text-lg font-semibold">
              Imágenes ({product.media.length})
            </h2>
            {product.media.length === 0 ? (
              <EmptyState
                title="Sin imágenes"
                description="No puede aprobarse una ficha sin imágenes."
              />
            ) : (
              <ul className="grid grid-cols-2 gap-3 md:grid-cols-3">
                {product.media.map((m, i) => (
                  <li key={m.id} className="rounded-panel border border-cloud bg-snow p-3">
                    <Thumb
                      mediaId={m.id}
                      alt={m.altText ?? `${product.name}, imagen ${i + 1}`}
                      size={140}
                    />
                    <p className="mt-2 text-[13px] text-fog">
                      {i === 0 ? 'Principal · ' : ''}
                      {m.mime.replace('image/', '').toUpperCase()} ·{' '}
                      {(m.sizeBytes / 1024).toFixed(0)} KB
                    </p>
                  </li>
                ))}
              </ul>
            )}
          </section>
          <section aria-labelledby="ofertas">
            <h2 id="ofertas" className="mb-3 text-lg font-semibold">
              Ofertas sobre esta ficha
            </h2>
            <DataTable<AdminListingRowDto>
              caption="Ofertas de comercios sobre la ficha"
              rows={product.listings}
              rowKey={(l) => l.id}
              empty={<EmptyState title="Ningún comercio ofrece este producto todavía" />}
              columns={[
                { key: 'merchant', header: 'Comercio', cell: (l) => l.merchant.name },
                {
                  key: 'variant',
                  header: 'Variante / SKU',
                  cell: (l) => (
                    <span>
                      {attrs(l.variantAttributes)}
                      <span className="block text-[13px] text-fog">SKU {l.sellerSku}</span>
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
                  key: 'stock',
                  header: 'Stock',
                  className: 'tabular-nums',
                  cell: (l) => l.available,
                },
                {
                  key: 'status',
                  header: 'Estado',
                  cell: (l) => <ListingStatusBadge status={l.status} />,
                },
              ]}
            />
            <p className="mt-2 text-[13px] text-fog">
              Las ofertas se moderan en{' '}
              <Link className="underline" href="/catalog/listings/moderation">
                Moderación de ofertas
              </Link>
              .
            </p>
          </section>
        </div>

        <aside className="space-y-4">
          <Card>
            <h2 className="text-lg font-semibold">Acciones</h2>
            <div className="mt-3">
              {canModerate ? (
                <ModerationActions
                  kind="product"
                  id={product.id}
                  actions={product.availableActions}
                />
              ) : (
                <p className="text-[13px] text-fog">Tu rol permite consultar, no moderar.</p>
              )}
            </div>
          </Card>
          <Card>
            <h2 className="text-lg font-semibold">Variantes</h2>
            <ul className="mt-2 space-y-1 text-[14px]">
              {product.variants.map((v) => (
                <li key={v.id} className="flex justify-between gap-2">
                  <span>{attrs(v.attributes)}</span>
                  <span className="text-fog">{v.isActive ? (v.gtin ?? '') : 'Desactivada'}</span>
                </li>
              ))}
              {product.variants.length === 0 ? <li className="text-fog">Sin variantes</li> : null}
            </ul>
          </Card>
          <Card>
            <h2 className="text-lg font-semibold">Datos</h2>
            <dl className="mt-2 space-y-1 text-[14px]">
              <div className="flex justify-between gap-2">
                <dt className="text-fog">Identificador</dt>
                <dd className="truncate">{product.slug}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-fog">Versión</dt>
                <dd>{product.version}</dd>
              </div>
              <div className="flex justify-between gap-2">
                <dt className="text-fog">Creada</dt>
                <dd>{new Date(product.createdAt).toLocaleString('es-PE')}</dd>
              </div>
            </dl>
          </Card>
        </aside>
      </div>
    </>
  );
}
