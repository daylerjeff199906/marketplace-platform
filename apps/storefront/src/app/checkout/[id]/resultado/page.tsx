import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import { formatMinor } from '@marketplace/contracts';
import { Alert, CheckoutStatusBadge, buttonClasses } from '@marketplace/ui';
import { InvoiceCards } from '../../../../components/invoice-cards';
import { OrderCard } from '../../../../components/order-parts';
import { requireBuyer, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Resultado del pedido', robots: { index: false } };

type Props = { params: Promise<{ id: string }> };

/** El resultado refleja el estado en la base de datos (nunca un parámetro de la URL). */
export default async function CheckoutResultPage({ params }: Props) {
  const { id } = await params;
  await requireBuyer(`/checkout/${id}/resultado`);
  let checkout;
  try {
    checkout = await (await serverApi()).buyer.checkout(id);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const paid = checkout.orders.filter(
    (o) => !['PENDING_PAYMENT', 'CANCELED', 'EXPIRED'].includes(o.status),
  );
  const api = await serverApi();
  const invoices = (
    await Promise.all(paid.map((o) => api.buyer.invoices(o.id).catch(() => [])))
  ).flat();
  const pending = checkout.orders.filter((o) => o.status === 'PENDING_PAYMENT');

  return (
    <div className="mx-auto max-w-[900px] px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <h1 className="text-[32px] font-semibold leading-tight">Resultado del pedido</h1>
        <CheckoutStatusBadge status={checkout.status} />
      </div>

      <div className="mt-6 space-y-3">
        {checkout.status === 'CANCELED' ? (
          <Alert tone="info" title="Pedido cancelado">
            Cancelaste este pedido y liberamos el stock reservado.
          </Alert>
        ) : null}
        {checkout.status === 'EXPIRED' ? (
          <Alert tone="warn" title="El plazo de pago venció">
            Liberamos el stock reservado. Puedes volver a armar tu carrito; la disponibilidad y los
            precios pueden haber cambiado.
          </Alert>
        ) : null}
        {checkout.status === 'PAYMENT_PENDING' ? (
          <Alert tone="warn" title="Pago pendiente">
            Tus {pending.length} pedido{pending.length === 1 ? '' : 's'} está
            {pending.length === 1 ? '' : 'n'} reservado
            {pending.length === 1 ? '' : 's'}, aún sin pago.{' '}
            <Link href={`/checkout/${id}/pagos`} className="underline underline-offset-2">
              Ir a pagos
            </Link>
          </Alert>
        ) : null}
        {checkout.status === 'PARTIALLY_PAID' ? (
          <Alert tone="warn" title="Pagado parcialmente">
            {paid.length} de {checkout.orders.length} pedidos están pagados. Los pagados se
            conservan y avanzan; solo falta pagar el resto.
          </Alert>
        ) : null}
        {checkout.status === 'PAID' ? (
          <Alert tone="ok" title="Todos tus pedidos están pagados">
            Cada vendedor preparará y despachará su pedido. Te avisaremos por correo cuando sea
            despachado.
          </Alert>
        ) : null}
      </div>

      <div className="mt-6 space-y-5">
        {checkout.orders.map((o) => (
          <OrderCard key={o.id} order={o} href={`/cuenta/pedidos/${o.id}`} />
        ))}
      </div>

      {invoices.length > 0 ? (
        <section aria-labelledby="comprobantes" className="mt-8">
          <h2 id="comprobantes" className="mb-1 text-lg font-semibold">
            Comprobantes de tu compra
          </h2>
          <p className="mb-3 text-[14px] text-steel">
            Todos tus comprobantes en un solo lugar. Cada tienda emite el suyo con su propio RUC.
          </p>
          <InvoiceCards invoices={invoices} />
        </section>
      ) : null}

      <p className="mt-6 text-right text-lg font-semibold tabular-nums">
        Total: {formatMinor(checkout.totalMinor)}
      </p>
      <div className="mt-6 flex flex-wrap gap-3">
        <Link href="/cuenta/pedidos" className={buttonClasses('primary')}>
          Mis pedidos
        </Link>
        <Link href="/buscar" className={buttonClasses('secondary')}>
          Seguir comprando
        </Link>
      </div>
    </div>
  );
}
