import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound, redirect } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import { formatMinor } from '@marketplace/contracts';
import { Alert, buttonClasses } from '@marketplace/ui';
import { FakeGateway } from '../../../components/fake-gateway';
import { requireBuyer, requireOnlineSales, serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Pasarela de prueba', robots: { index: false } };

type Props = { params: Promise<{ intentId: string }> };

/** Pasarela SIMULADA. Con un proveedor real esta ruta no existe (la API responde 404). */
export default async function FakeGatewayPage({ params }: Props) {
  const { intentId } = await params;
  await requireOnlineSales();
  await requireBuyer(`/pagar/${intentId}`);
  let charge;
  try {
    charge = await (await serverApi()).buyer.fakeCharge(intentId);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const intent = await (await serverApi()).buyer.payment(intentId);
  // Un pago ya resuelto no se vuelve a decidir aquí: se muestra el estado real.
  if (intent.status !== 'PENDING' && intent.status !== 'CREATED') {
    redirect(`/checkout/${charge.checkoutId}/resultado`);
  }

  return (
    <div className="mx-auto max-w-[560px] px-4 py-10 sm:px-6">
      <p className="inline-flex rounded-badge border border-cloud bg-snow px-3 py-1 text-[12px] font-medium uppercase tracking-wide text-steel">
        Modo prueba
      </p>
      <h1 className="mt-3 text-[32px] font-semibold leading-tight">Pasarela de pago simulada</h1>
      <Alert tone="warn" title="No se realiza ningún cobro real" className="mt-5">
        Esta pantalla solo existe en desarrollo y pruebas. Elige el resultado para ver cómo
        reacciona el marketplace: el pedido solo se confirma cuando la API verifica el pago con el
        proveedor.
      </Alert>

      <section
        className="mt-6 rounded-[12px] border border-cloud bg-snow p-6"
        aria-label="Resumen del cobro"
      >
        <dl className="space-y-2 text-[15px]">
          <div className="flex justify-between gap-4">
            <dt className="text-steel">Comercio</dt>
            <dd className="text-right font-medium">{charge.merchantName}</dd>
          </div>
          <div className="flex justify-between gap-4">
            <dt className="text-steel">Pedido</dt>
            <dd>#{charge.orderNumber}</dd>
          </div>
          <div className="flex justify-between gap-4 border-t border-cloud pt-3 text-lg font-semibold">
            <dt>Importe</dt>
            <dd className="tabular-nums">{formatMinor(charge.amountMinor)}</dd>
          </div>
        </dl>
      </section>

      <div className="mt-6">
        <FakeGateway intentId={intentId} checkoutId={charge.checkoutId} />
      </div>
      <p className="mt-6">
        <Link href={`/checkout/${charge.checkoutId}/pagos`} className={buttonClasses('secondary')}>
          Volver a mis pagos
        </Link>
      </p>
    </div>
  );
}
