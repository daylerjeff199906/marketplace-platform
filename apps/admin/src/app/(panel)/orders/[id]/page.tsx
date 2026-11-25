import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import {
  FULFILLMENT_LABELS,
  SELLER_ORDER_STATUS_LABELS,
  describeAttributes,
  formatMinor,
  formatWeight,
} from '@marketplace/contracts';
import { Card, DataTable, OrderStatusBadge, PageHeader } from '@marketplace/ui';
import { requireAdmin, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Detalle del pedido' };

type Props = { params: Promise<{ id: string }> };
const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

export default async function AdminOrderDetail({ params }: Props) {
  const { id } = await params;
  await requireAdmin();
  let order;
  try {
    order = await (await serverApi()).admin.order(id);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  return (
    <>
      <PageHeader
        title={`Pedido #${order.number}`}
        description={`${order.merchant.name} · ${fmt(order.createdAt)}`}
        breadcrumb={[{ label: 'Pedidos', href: '/orders' }, { label: `#${order.number}` }]}
        actions={<OrderStatusBadge status={order.status} />}
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <DataTable
            caption="Líneas del pedido (snapshot de la compra)"
            rows={order.items}
            rowKey={(i) => i.id}
            empty={<p>Sin líneas</p>}
            columns={[
              {
                key: 'p',
                header: 'Producto',
                cell: (i) => (
                  <span>
                    <span className="block font-medium">{i.productName}</span>
                    <span className="block text-[13px] text-fog">
                      {describeAttributes(i.variantAttributes)} · SKU {i.sellerSku}
                    </span>
                  </span>
                ),
              },
              { key: 'q', header: 'Cant.', className: 'tabular-nums', cell: (i) => i.quantity },
              {
                key: 'u',
                header: 'Precio',
                className: 'tabular-nums',
                cell: (i) => formatMinor(i.unitPriceMinor),
              },
              {
                key: 't',
                header: 'Total',
                className: 'tabular-nums',
                cell: (i) => formatMinor(i.totalMinor),
              },
            ]}
          />
          <Card>
            <dl className="space-y-1 text-[14px]">
              <div className="flex justify-between">
                <dt className="text-steel">Productos</dt>
                <dd className="tabular-nums">{formatMinor(order.subtotalMinor)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-steel">Envío</dt>
                <dd className="tabular-nums">{formatMinor(order.shippingMinor)}</dd>
              </div>
              <div className="flex justify-between border-t border-cloud pt-2 text-base font-semibold">
                <dt>Total</dt>
                <dd className="tabular-nums">{formatMinor(order.totalMinor)}</dd>
              </div>
              <div className="flex justify-between text-[12px] text-fog">
                <dt>IGV contenido (referencial)</dt>
                <dd className="tabular-nums">{formatMinor(order.taxMinor)}</dd>
              </div>
            </dl>
          </Card>
          <section aria-labelledby="hist">
            <h2 id="hist" className="mb-3 text-lg font-semibold">
              Historial
            </h2>
            <ol className="space-y-2 border-l border-cloud pl-5">
              {order.events.map((e, i) => (
                <li key={`${e.createdAt}-${i}`} className="relative">
                  <span
                    aria-hidden="true"
                    className="absolute -left-[26px] top-1.5 size-2.5 rounded-pill bg-obsidian"
                  />
                  <p className="font-medium">{SELLER_ORDER_STATUS_LABELS[e.to]}</p>
                  <p className="text-[13px] text-fog">
                    {fmt(e.createdAt)}
                    {e.reason ? ` · ${e.reason}` : ''}
                  </p>
                </li>
              ))}
            </ol>
          </section>
        </div>
        <aside className="space-y-4">
          <Card>
            <h2 className="text-lg font-semibold">Comprador</h2>
            <p className="mt-2">{order.buyer.name}</p>
            <p className="text-[14px] text-steel">{order.buyer.email}</p>
          </Card>
          <Card>
            <h2 className="text-lg font-semibold">Entrega</h2>
            <p className="mt-2 text-[14px]">
              <strong>{FULFILLMENT_LABELS[order.fulfillment]}</strong>
              {order.billableGrams !== null ? (
                <span className="text-fog">
                  {' '}
                  · peso facturable {formatWeight(order.billableGrams)}
                </span>
              ) : null}
            </p>
            {order.pickup ? (
              <p className="mt-1 text-[14px] text-steel">Retiro en: {order.pickup.addressLine}</p>
            ) : null}
            <address className="mt-2 text-[14px] not-italic">
              <p className="font-medium">{order.shippingAddress.recipientName}</p>
              <p>{order.shippingAddress.phone}</p>
              <p>
                {order.shippingAddress.addressLine}, {order.shippingAddress.department}
              </p>
            </address>
            {order.shipment ? (
              <p className="mt-3 rounded-input bg-paper px-3 py-2 text-[14px]">
                {order.shipment.carrier}
                {order.shipment.trackingCode ? ` · ${order.shipment.trackingCode}` : ''}
              </p>
            ) : null}
          </Card>
          <Card>
            <h2 className="text-lg font-semibold">Origen</h2>
            <p className="mt-2 text-[14px]">
              Checkout{' '}
              <Link
                href={`/checkouts/${order.checkoutId}`}
                className="underline underline-offset-2"
              >
                {order.checkoutId.slice(0, 8)}…
              </Link>
            </p>
          </Card>
        </aside>
      </div>
    </>
  );
}
