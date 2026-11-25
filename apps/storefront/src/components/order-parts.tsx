import Link from 'next/link';
import {
  SELLER_ORDER_STATUS_LABELS,
  describeAttributes,
  formatMinor,
  type SellerOrderDto,
} from '@marketplace/contracts';
import { OrderStatusBadge } from '@marketplace/ui';
import { mediaUrl } from '../lib/catalog';

export const fmtDate = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

/** Pedido de un vendedor: líneas con snapshot, importes y estado. */
export function OrderCard({ order, href }: { order: SellerOrderDto; href?: string }) {
  return (
    <section
      className="rounded-[12px] border border-cloud bg-snow p-5 sm:p-6"
      aria-label={`Pedido ${order.number}`}
    >
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <p className="text-[13px] text-fog">Pedido #{order.number}</p>
          <h3 className="text-lg font-semibold">
            <Link href={`/tiendas/${order.merchant.slug}`} className="hover:underline">
              {order.merchant.name}
            </Link>
          </h3>
        </div>
        <OrderStatusBadge status={order.status} />
      </div>
      <ul className="mt-4 divide-y divide-cloud">
        {order.items.map((i) => (
          <li key={i.id} className="flex items-center gap-3 py-3">
            <div className="size-14 shrink-0 overflow-hidden rounded-input border border-cloud bg-paper">
              {i.coverMediaId ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={mediaUrl(i.coverMediaId)}
                  alt=""
                  width={56}
                  height={56}
                  loading="lazy"
                  className="size-full object-cover"
                />
              ) : null}
            </div>
            <div className="min-w-0 flex-1">
              <p className="truncate font-medium">{i.productName}</p>
              <p className="text-[13px] text-fog">
                {describeAttributes(i.variantAttributes)} · {i.quantity} ×{' '}
                {formatMinor(i.unitPriceMinor)}
              </p>
            </div>
            <p className="tabular-nums">{formatMinor(i.totalMinor)}</p>
          </li>
        ))}
      </ul>
      <dl className="mt-3 space-y-1 border-t border-cloud pt-3 text-[14px]">
        <div className="flex justify-between">
          <dt className="text-steel">Productos</dt>
          <dd className="tabular-nums">{formatMinor(order.subtotalMinor)}</dd>
        </div>
        <div className="flex justify-between">
          <dt className="text-steel">
            {order.fulfillment === 'PICKUP' ? 'Recojo en tienda' : 'Envío'}
          </dt>
          <dd className="tabular-nums">
            {BigInt(order.shippingMinor) === 0n ? 'Gratis' : formatMinor(order.shippingMinor)}
          </dd>
        </div>
        <div className="flex justify-between text-base font-semibold">
          <dt>Total</dt>
          <dd className="tabular-nums">{formatMinor(order.totalMinor)}</dd>
        </div>
      </dl>
      {order.fulfillment === 'PICKUP' && order.pickup ? (
        <div className="mt-3 rounded-input bg-paper px-3 py-2 text-[14px]">
          <p className="font-medium">
            {order.shipment?.deliveredAt
              ? 'Retirado en tienda'
              : order.shipment
                ? 'Listo para recoger'
                : 'Recojo en tienda'}
          </p>
          <p>{order.pickup.addressLine}</p>
          {order.pickup.hours ? <p className="text-steel">Horario: {order.pickup.hours}</p> : null}
          {order.pickup.instructions ? (
            <p className="text-steel">{order.pickup.instructions}</p>
          ) : null}
          {!order.shipment ? (
            <p className="text-fog">Te avisaremos por correo cuando esté listo para recoger.</p>
          ) : null}
        </div>
      ) : order.shipment ? (
        <p className="mt-3 rounded-input bg-paper px-3 py-2 text-[14px]">
          Despachado con <strong>{order.shipment.carrier}</strong>
          {order.shipment.trackingCode ? ` · seguimiento ${order.shipment.trackingCode}` : ''}
        </p>
      ) : null}
      {href ? (
        <p className="mt-3 text-right">
          <Link href={href} className="text-[14px] underline underline-offset-2">
            Ver detalle
          </Link>
        </p>
      ) : null}
    </section>
  );
}

export function OrderTimeline({ order }: { order: SellerOrderDto }) {
  return (
    <ol aria-label="Historial del pedido" className="space-y-3 border-l border-cloud pl-5">
      {order.events.map((e, i) => (
        <li key={`${e.createdAt}-${i}`} className="relative">
          <span
            aria-hidden="true"
            className="absolute -left-[26px] top-1.5 size-2.5 rounded-pill bg-obsidian"
          />
          <p className="font-medium">{SELLER_ORDER_STATUS_LABELS[e.to]}</p>
          <p className="text-[13px] text-fog">
            {fmtDate(e.createdAt)}
            {e.reason ? ` · ${e.reason}` : ''}
          </p>
        </li>
      ))}
    </ol>
  );
}
