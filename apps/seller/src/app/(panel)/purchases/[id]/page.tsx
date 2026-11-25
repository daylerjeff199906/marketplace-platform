import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PURCHASE_STATUS_LABELS, formatMinor, type PurchaseItemDto } from '@marketplace/contracts';
import { ApiError } from '@marketplace/api-client';
import { Alert, DataTable, EmptyState, PageHeader, StatusBadge } from '@marketplace/ui';
import { PurchaseActions } from '../../../../components/purchase-actions';
import { requireMerchant, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Compra' };

const dateLabel = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('es-PE', { dateStyle: 'long' });

export default async function PurchaseDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { merchant } = await requireMerchant();
  const purchase = await (await serverApi()).seller.purchase(id).catch((e: unknown) => {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) return null;
    throw e;
  });
  if (!purchase) notFound();
  const canWrite = merchant.myPermissions.includes('purchases:write');

  return (
    <>
      <PageHeader
        title={`Compra ${purchase.reference ?? ''}`.trim()}
        description={`${dateLabel(purchase.purchasedOn)} · ${purchase.supplier?.name ?? 'Sin proveedor'}`}
        breadcrumb={[
          { label: 'Catálogo' },
          { label: 'Compras', href: '/purchases' },
          { label: 'Detalle' },
        ]}
        actions={
          canWrite && purchase.status === 'RECEIVED' ? <PurchaseActions purchaseId={id} /> : null
        }
      />
      {purchase.status === 'CANCELED' ? (
        <Alert tone="warn" title="Compra anulada" className="mb-4">
          {purchase.cancelReason}
          {purchase.canceledAt ? ` · ${new Date(purchase.canceledAt).toLocaleString('es-PE')}` : ''}
          . El inventario se corrigió con un movimiento compensatorio.
        </Alert>
      ) : null}
      <dl className="mb-4 grid gap-3 text-sm sm:grid-cols-3">
        <div className="rounded-panel border border-cloud bg-snow px-4 py-3">
          <dt className="text-steel">Estado</dt>
          <dd className="mt-1">
            <StatusBadge tone={purchase.status === 'RECEIVED' ? 'ok' : 'warn'}>
              {PURCHASE_STATUS_LABELS[purchase.status]}
            </StatusBadge>
          </dd>
        </div>
        <div className="rounded-panel border border-cloud bg-snow px-4 py-3">
          <dt className="text-steel">Total</dt>
          <dd className="text-xl font-semibold tabular-nums">{formatMinor(purchase.totalMinor)}</dd>
        </div>
        <div className="rounded-panel border border-cloud bg-snow px-4 py-3">
          <dt className="text-steel">Registrada por</dt>
          <dd>{purchase.createdByName ?? '—'}</dd>
        </div>
      </dl>
      {purchase.notes ? <p className="mb-4 text-steel">{purchase.notes}</p> : null}
      <DataTable<PurchaseItemDto>
        caption="Mercadería de la compra"
        rows={purchase.items}
        rowKey={(i) => i.id}
        empty={<EmptyState title="Sin líneas" description="Esta compra no tiene líneas." />}
        columns={[
          {
            key: 'product',
            header: 'Producto',
            cell: (i) => (
              <span>
                <span className="block font-medium">{i.productName}</span>
                <span className="block text-[13px] text-fog">SKU {i.sellerSku}</span>
              </span>
            ),
          },
          { key: 'wh', header: 'Almacén', cell: (i) => i.warehouseName },
          { key: 'qty', header: 'Cantidad', className: 'tabular-nums', cell: (i) => i.quantity },
          {
            key: 'cost',
            header: 'Costo unitario',
            className: 'tabular-nums',
            cell: (i) => formatMinor(i.unitCostMinor),
          },
          {
            key: 'total',
            header: 'Subtotal',
            className: 'tabular-nums',
            cell: (i) => formatMinor(i.lineTotalMinor),
          },
        ]}
      />
    </>
  );
}
