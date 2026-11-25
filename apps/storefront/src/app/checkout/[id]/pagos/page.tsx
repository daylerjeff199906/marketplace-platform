import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import { formatMinor } from '@marketplace/contracts';
import { Alert, CheckoutStatusBadge, buttonClasses } from '@marketplace/ui';
import { CancelCheckoutButton } from '../../../../components/cancel-checkout';
import { PayButton } from '../../../../components/pay-button';
import { OrderCard, fmtDate } from '../../../../components/order-parts';
import { requireBuyer, requireOnlineSales, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Pagos', robots: { index: false } };

type Props = { params: Promise<{ id: string }> };

export default async function CheckoutPaymentsPage({ params }: Props) {
  const { id } = await params;
  await requireOnlineSales();
  await requireBuyer(`/checkout/${id}/pagos`);
  let checkout;
  try {
    checkout = await (await serverApi()).buyer.checkout(id);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  // Con pagos parciales se queda aquí: faltan pedidos por pagar.
  if (checkout.status !== 'PAYMENT_PENDING' && checkout.status !== 'PARTIALLY_PAID') {
    redirect(`/checkout/${id}/resultado`);
  }
  const partial = checkout.status === 'PARTIALLY_PAID';

  return (
    <div className="mx-auto max-w-[900px] px-4 py-10 sm:px-6">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1 className="text-[32px] font-semibold leading-tight">Pagos</h1>
          <p className="mt-1 text-steel">
            Tienes un pedido por cada vendedor. Cada uno se paga y se sigue por separado.
          </p>
        </div>
        <CheckoutStatusBadge status={checkout.status} />
      </div>

      <Alert tone="info" title="Stock reservado" className="mt-6">
        Reservamos tus productos hasta el {fmtDate(checkout.expiresAt)}. Pasado ese plazo sin pago,
        el stock se libera.
      </Alert>
      {partial ? (
        <Alert tone="warn" title="Pagado parcialmente" className="mt-3">
          Los pedidos ya pagados avanzan por separado. Paga el resto antes del plazo o cancélalos:
          lo pagado no se pierde.
        </Alert>
      ) : null}

      <div className="mt-6 space-y-5">
        {checkout.orders.map((o) => (
          <div key={o.id}>
            <OrderCard order={o} />
            {o.status === 'PENDING_PAYMENT' ? (
              <div className="mt-2 flex justify-end">
                <PayButton orderId={o.id} label={`Pagar ${formatMinor(o.totalMinor)}`} />
              </div>
            ) : null}
          </div>
        ))}
      </div>

      <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-cloud bg-snow p-5">
        <div>
          <p className="text-[13px] text-fog">Total del checkout</p>
          <p className="text-2xl font-semibold tabular-nums">{formatMinor(checkout.totalMinor)}</p>
          <p className="text-[13px] text-fog">
            Entrega a {checkout.address.recipientName}, {checkout.address.addressLine},{' '}
            {checkout.address.department}
          </p>
        </div>
        <div className="flex gap-2">
          <Link href="/cuenta/pedidos" className={buttonClasses('secondary')}>
            Mis pedidos
          </Link>
          <CancelCheckoutButton checkoutId={checkout.id} partial={partial} />
        </div>
      </div>
    </div>
  );
}
