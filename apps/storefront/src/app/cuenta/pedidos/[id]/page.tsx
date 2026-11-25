import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import {
  FISCAL_DOC_LABELS,
  INVOICE_STATUS_LABELS,
  SHIPMENT_EVENT_STATUSES,
  formatMinor,
} from '@marketplace/contracts';
import { Alert, Card, StatusBadge } from '@marketplace/ui';
import { ReturnRequestButton } from '../../../../components/return-request';
import { OrderCard, OrderTimeline, fmtDate } from '../../../../components/order-parts';
import { requireBuyer, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Detalle del pedido', robots: { index: false } };

type Props = { params: Promise<{ id: string }> };

export default async function OrderDetailPage({ params }: Props) {
  const { id } = await params;
  await requireBuyer(`/cuenta/pedidos/${id}`);
  let order;
  try {
    order = await (await serverApi()).buyer.order(id);
  } catch (e) {
    // 404 tanto si no existe como si es de otro comprador.
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const api = await serverApi();
  const paidLike = !['PENDING_PAYMENT', 'CANCELED', 'EXPIRED'].includes(order.status);
  const [invoices, tracking] = paidLike
    ? await Promise.all([api.buyer.invoices(id), api.buyer.tracking(id)])
    : [[], []];
  return (
    <div className="mx-auto max-w-[900px] px-4 py-10 sm:px-6">
      <p className="mb-2 text-[13px] text-fog">
        <Link href="/cuenta/pedidos" className="hover:underline">
          Mis pedidos
        </Link>{' '}
        / #{order.number}
      </p>
      <h1 className="text-[32px] font-semibold leading-tight">Pedido #{order.number}</h1>
      <p className="mt-1 text-steel">Realizado el {fmtDate(order.createdAt)}</p>
      {order.status === 'PENDING_PAYMENT' ? (
        <Alert tone="warn" title="Pago pendiente" className="mt-4">
          Stock reservado hasta {order.expiresAt ? fmtDate(order.expiresAt) : '—'}.{' '}
          <Link
            href={`/checkout/${order.checkoutId}/pagos`}
            className="underline underline-offset-2"
          >
            Ir a pagos
          </Link>
        </Alert>
      ) : null}
      <div className="mt-6 grid gap-8 lg:grid-cols-[1fr_280px]">
        <OrderCard order={order} />
        <section aria-labelledby="hist">
          <h2 id="hist" className="mb-3 text-lg font-semibold">
            Seguimiento
          </h2>
          <OrderTimeline order={order} />
          {tracking.length > 0 ? (
            <>
              <h3 className="mb-2 mt-6 font-semibold">Envío</h3>
              <ol
                aria-label="Seguimiento del envío"
                className="space-y-2 border-l border-cloud pl-5"
              >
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
                      {fmtDate(e.createdAt)}
                      {e.message ? ` · ${e.message}` : ''}
                    </p>
                  </li>
                ))}
              </ol>
            </>
          ) : null}
        </section>
      </div>

      {invoices.length > 0 ? (
        <section aria-labelledby="docs" className="mt-8">
          <h2 id="docs" className="mb-3 text-lg font-semibold">
            Comprobantes
          </h2>
          <ul className="space-y-3">
            {invoices.map((inv) => (
              <li key={inv.id}>
                <Card radius="editorial">
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <p className="font-medium">
                        {FISCAL_DOC_LABELS[inv.type]} {inv.number ?? '(en proceso)'}
                      </p>
                      <p className="text-[13px] text-fog">
                        {inv.issuer
                          ? `Emitido por ${inv.issuer.legalName} · RUC ${inv.issuer.ruc}`
                          : 'Se emitirá en breve'}{' '}
                        · {formatMinor(inv.totalMinor)}
                      </p>
                    </div>
                    <StatusBadge
                      tone={
                        inv.status === 'REJECTED'
                          ? 'err'
                          : inv.status === 'ACCEPTED'
                            ? 'ok'
                            : 'info'
                      }
                    >
                      {INVOICE_STATUS_LABELS[inv.status]}
                    </StatusBadge>
                  </div>
                  {inv.simulated ? (
                    <p className="mt-2 text-[13px] text-warn-fg">
                      Documento SIMULADO (modo prueba): no tiene validez tributaria.
                    </p>
                  ) : null}
                  {inv.assets.length > 0 ? (
                    <p className="mt-3 flex flex-wrap gap-3 text-[14px]">
                      {inv.assets.map((a) => (
                        <a
                          key={a.kind}
                          href={`/api/v1/invoices/${inv.id}/assets/${a.kind.toLowerCase()}`}
                          className="underline underline-offset-2"
                        >
                          Descargar {a.kind}
                        </a>
                      ))}
                    </p>
                  ) : null}
                </Card>
              </li>
            ))}
          </ul>
        </section>
      ) : null}

      {order.status === 'DELIVERED' ? (
        <div className="mt-8 flex flex-wrap items-center justify-between gap-3 rounded-[12px] border border-cloud bg-snow p-5">
          <p className="text-steel">
            ¿Algo salió mal con tu pedido? Puedes pedir una devolución dentro del plazo.
          </p>
          <ReturnRequestButton order={order} />
        </div>
      ) : null}
    </div>
  );
}
