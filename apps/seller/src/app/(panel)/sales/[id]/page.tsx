import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import {
  SALE_PAYMENT_METHOD_LABELS,
  SALE_STATUS_LABELS,
  formatMinor,
  type SaleItemDto,
} from '@marketplace/contracts';
import { ApiError } from '@marketplace/api-client';
import { Alert, DataTable, EmptyState, PageHeader, StatusBadge } from '@marketplace/ui';
import { SaleActions } from '../../../../components/sale-actions';
import { requireMerchant, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Venta' };

const dateLabel = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('es-PE', { dateStyle: 'long' });

export default async function SaleDetailPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const { merchant } = await requireMerchant();
  const sale = await (await serverApi()).seller.sale(id).catch((e: unknown) => {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) return null;
    throw e;
  });
  if (!sale) notFound();
  const canCancel = merchant.myPermissions.includes('sales:cancel') && sale.status === 'COMPLETED';

  return (
    <>
      <PageHeader
        title={`Venta N.° ${sale.number}`}
        description={`${dateLabel(sale.soldOn)} · ${sale.customer?.name ?? 'Sin cliente'}`}
        breadcrumb={[
          { label: 'Ventas' },
          { label: 'Ventas directas', href: '/sales' },
          { label: 'Detalle' },
        ]}
        actions={canCancel ? <SaleActions saleId={id} /> : null}
      />
      {sale.status === 'CANCELED' ? (
        <Alert tone="warn" title="Venta anulada" className="mb-4">
          {sale.cancelReason}
          {sale.canceledAt ? ` · ${new Date(sale.canceledAt).toLocaleString('es-PE')}` : ''}. El
          stock volvió al inventario.
        </Alert>
      ) : null}
      <dl className="mb-4 grid gap-3 text-sm sm:grid-cols-4">
        <div className="rounded-panel border border-cloud bg-snow px-4 py-3">
          <dt className="text-steel">Estado</dt>
          <dd className="mt-1">
            <StatusBadge tone={sale.status === 'COMPLETED' ? 'ok' : 'warn'}>
              {SALE_STATUS_LABELS[sale.status]}
            </StatusBadge>
          </dd>
        </div>
        <div className="rounded-panel border border-cloud bg-snow px-4 py-3">
          <dt className="text-steel">Total</dt>
          <dd className="text-xl font-semibold tabular-nums">{formatMinor(sale.totalMinor)}</dd>
          {sale.discountMinor !== '0' ? (
            <dd className="text-[13px] text-fog">
              Subtotal {formatMinor(sale.subtotalMinor)} − descuento{' '}
              {formatMinor(sale.discountMinor)}
            </dd>
          ) : null}
        </div>
        <div className="rounded-panel border border-cloud bg-snow px-4 py-3">
          <dt className="text-steel">Medio de pago</dt>
          <dd>{SALE_PAYMENT_METHOD_LABELS[sale.paymentMethod]}</dd>
        </div>
        <div className="rounded-panel border border-cloud bg-snow px-4 py-3">
          <dt className="text-steel">Registrada por</dt>
          <dd>{sale.createdByName ?? '—'}</dd>
        </div>
      </dl>
      {sale.notes ? <p className="mb-4 text-steel">{sale.notes}</p> : null}
      <DataTable<SaleItemDto>
        caption="Productos de la venta"
        rows={sale.items}
        rowKey={(i) => i.id}
        empty={<EmptyState title="Sin líneas" description="Esta venta no tiene líneas." />}
        columns={[
          {
            key: 'product',
            header: 'Producto',
            cell: (i) => (
              <span>
                <span className="block font-medium">{i.productName}</span>
                <span className="block text-[13px] text-fog">
                  {i.variantLabel} · SKU {i.sellerSku}
                </span>
              </span>
            ),
          },
          { key: 'wh', header: 'Almacén', cell: (i) => i.warehouseName },
          { key: 'qty', header: 'Cantidad', className: 'tabular-nums', cell: (i) => i.quantity },
          {
            key: 'price',
            header: 'Precio unitario',
            className: 'tabular-nums',
            cell: (i) => formatMinor(i.unitPriceMinor),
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
