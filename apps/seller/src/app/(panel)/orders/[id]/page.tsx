import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import {
  FULFILLMENT_LABELS,
  SELLER_ORDER_STATUS_LABELS,
  SHIPMENT_EVENT_STATUSES,
  describeAttributes,
  formatMinor,
  formatWeight,
} from '@marketplace/contracts';
import { Alert, Card, DataTable, OrderStatusBadge, PageHeader } from '@marketplace/ui';
import { OrderActions } from '../../../../components/order-actions';
import { TrackingForm } from '../../../../components/tracking-form';
import { serverApi } from '../../../../lib/api';
import { Thumb } from '../../../../lib/catalog';

export const metadata: Metadata = { title: 'Detalle del pedido' };

type Props = { params: Promise<{ id: string }> };

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

export default async function SellerOrderPage({ params }: Props) {
  const { id } = await params;
  let order;
  try {
    order = await (await serverApi()).seller.order(id);
  } catch (e) {
    // Pedido de otro comercio o inexistente: 404 sin distinguir.
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const net = BigInt(order.totalMinor);
  const tracking = order.shipment ? await (await serverApi()).seller.sellerTracking(id) : [];

  return (
    <>
      <PageHeader
        title={`Pedido #${order.number}`}
        description={`Recibido el ${fmt(order.createdAt)}`}
        breadcrumb={[{ label: 'Pedidos', href: '/orders' }, { label: `#${order.number}` }]}
        actions={<OrderStatusBadge status={order.status} />}
      />

      {order.status === 'PENDING_PAYMENT' ? (
        <Alert tone="warn" title="Pago pendiente" className="mb-4">
          El comprador aún no pagó. Cuando el pago se confirme podrás preparar y despachar. Si no
          paga a tiempo, el stock reservado se libera
          {order.expiresAt ? ` (vence el ${fmt(order.expiresAt)})` : ''}.
        </Alert>
      ) : null}
      {order.status === 'CANCELED' || order.status === 'EXPIRED' ? (
        <Alert tone="info" title={SELLER_ORDER_STATUS_LABELS[order.status]} className="mb-4">
          Este pedido ya no se atiende; el stock reservado fue liberado.
        </Alert>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <div className="space-y-6">
          <section aria-labelledby="items">
            <h2 id="items" className="mb-3 text-lg font-semibold">
              Artículos
            </h2>
            <DataTable
              caption="Artículos del pedido"
              rows={order.items}
              rowKey={(i) => i.id}
              empty={<p>Sin artículos</p>}
              columns={[
                {
                  key: 'p',
                  header: 'Producto',
                  cell: (i) => (
                    <span className="flex items-center gap-3">
                      <Thumb mediaId={i.coverMediaId} alt={i.productName} size={44} />
                      <span className="min-w-0">
                        <span className="block truncate font-medium">{i.productName}</span>
                        <span className="block text-[13px] text-fog">
                          {describeAttributes(i.variantAttributes)} · SKU {i.sellerSku}
                        </span>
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
            <dl className="mt-3 space-y-1 text-[14px]">
              <div className="flex justify-between">
                <dt className="text-steel">Productos</dt>
                <dd className="tabular-nums">{formatMinor(order.subtotalMinor)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-steel">Envío cobrado</dt>
                <dd className="tabular-nums">{formatMinor(order.shippingMinor)}</dd>
              </div>
              <div className="flex justify-between border-t border-cloud pt-2 text-base font-semibold">
                <dt>Total del pedido</dt>
                <dd className="tabular-nums">{formatMinor(net.toString())}</dd>
              </div>
              <p className="text-[12px] text-fog">
                IGV contenido referencial: {formatMinor(order.taxMinor)}. No incluye comisiones ni
                costos del proveedor de pagos: revisa el detalle en Comisiones y Pagos.
              </p>
            </dl>
          </section>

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
            <h2 className="text-lg font-semibold">Acciones</h2>
            <div className="mt-3">
              <OrderActions order={order} />
              <p className="mt-3">
                <a
                  href={`/orders/${order.id}/guia`}
                  className="text-[14px] underline underline-offset-2"
                >
                  Ver guía de despacho
                </a>
              </p>
            </div>
          </Card>
          {order.shipment ? (
            <Card>
              <h2 className="text-lg font-semibold">Seguimiento del envío</h2>
              <ol className="mt-3 space-y-2 border-l border-cloud pl-5">
                {tracking.map((e, i) => (
                  <li key={`${e.createdAt}-${i}`} className="relative text-[14px]">
                    <span
                      aria-hidden="true"
                      className="absolute -left-[26px] top-1.5 size-2.5 rounded-pill bg-obsidian"
                    />
                    <p className="font-medium">
                      {e.status === 'SHIPPED'
                        ? 'Despachado'
                        : e.status === 'DELIVERED'
                          ? 'Entregado'
                          : SHIPMENT_EVENT_STATUSES[e.status]}
                    </p>
                    <p className="text-[13px] text-fog">
                      {fmt(e.createdAt)}
                      {e.message ? ` · ${e.message}` : ''}
                    </p>
                  </li>
                ))}
              </ol>
              {order.status === 'SHIPPED' ? (
                <div className="mt-4 border-t border-cloud pt-4">
                  <TrackingForm orderId={order.id} />
                </div>
              ) : null}
            </Card>
          ) : null}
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
              <p className="mt-1 text-[14px] text-steel">
                El comprador retira en: {order.pickup.addressLine}. No hace falta transportista.
              </p>
            ) : null}
            {order.shippingAddress ? (
              <address className="mt-2 text-[14px] not-italic">
                <p className="font-medium">{order.shippingAddress.recipientName}</p>
                <p>{order.shippingAddress.phone}</p>
                <p>
                  {order.shippingAddress.addressLine}, {order.shippingAddress.department}
                </p>
                {order.shippingAddress.reference ? (
                  <p className="text-fog">Ref.: {order.shippingAddress.reference}</p>
                ) : null}
              </address>
            ) : (
              <p className="mt-2 text-[14px] text-fog">
                Los datos de entrega del comprador se muestran cuando el pedido está pagado.
              </p>
            )}
            {order.shipment ? (
              <p className="mt-3 rounded-input bg-paper px-3 py-2 text-[14px]">
                {order.shipment.carrier}
                {order.shipment.trackingCode ? ` · ${order.shipment.trackingCode}` : ''}
                {order.shipment.shippedAt ? (
                  <span className="block text-fog">Despachado {fmt(order.shipment.shippedAt)}</span>
                ) : null}
                {order.shipment.deliveredAt ? (
                  <span className="block text-fog">
                    Entregado {fmt(order.shipment.deliveredAt)}
                  </span>
                ) : null}
              </p>
            ) : null}
          </Card>
        </aside>
      </div>
    </>
  );
}
