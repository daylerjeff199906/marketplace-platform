import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import {
  PlatformPermission,
  RECONCILIATION_TYPE_LABELS,
  formatMinor,
} from '@marketplace/contracts';
import {
  Alert,
  Card,
  CommissionStatusBadge,
  DataTable,
  OrderStatusBadge,
  PageHeader,
  PaymentStatusBadge,
  StatusBadge,
} from '@marketplace/ui';
import { PaymentActions } from '../../../../components/refund-panel';
import { ResolveCaseButton } from '../../../../components/resolve-case';
import { can, requireAdmin, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Detalle del pago' };

type Props = {
  params: Promise<{ id: string }>;
  searchParams: Promise<{ returnId?: string }>;
};
const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
const pct = (bps: number) => `${(bps / 100).toFixed(2).replace('.', ',')} %`;

export default async function AdminPaymentDetail({ params, searchParams }: Props) {
  const { id } = await params;
  const { returnId } = await searchParams;
  const me = await requireAdmin();
  let p;
  try {
    p = await (await serverApi()).admin.payment(id);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const canRefund = can(me, PlatformPermission.PAYMENTS_REFUND);
  const openCases = p.cases.filter((c) => c.status === 'OPEN');

  return (
    <>
      <PageHeader
        title={`Pago del pedido #${p.orderNumber}`}
        description={`${p.merchantName} · ${fmt(p.createdAt)}`}
        breadcrumb={[{ label: 'Pagos', href: '/payments' }, { label: `#${p.orderNumber}` }]}
        actions={<PaymentStatusBadge status={p.status} />}
      />
      {p.simulated ? (
        <Alert tone="warn" title="Proveedor simulado" className="mb-4">
          Este pago pasó por la pasarela de prueba: no se movió dinero real.
        </Alert>
      ) : null}
      {openCases.length > 0 ? (
        <Alert tone="warn" title="Tiene casos de conciliación abiertos" className="mb-4">
          Revisa el detalle abajo. Un pago tardío no vende ni descuenta stock: se devuelve al
          comprador o se resuelve manualmente.
        </Alert>
      ) : null}

      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_340px]">
        <div className="space-y-6">
          <Card>
            <dl className="grid gap-x-6 gap-y-3 text-[14px] sm:grid-cols-2">
              <div>
                <dt className="text-fog">Importe cobrado</dt>
                <dd className="text-xl font-semibold tabular-nums">{formatMinor(p.amountMinor)}</dd>
              </div>
              <div>
                <dt className="text-fog">Comisión de la plataforma</dt>
                <dd className="text-xl font-semibold tabular-nums">
                  {formatMinor(p.marketplaceFeeMinor)}
                </dd>
              </div>
              <div>
                <dt className="text-fog">Reembolsado</dt>
                <dd className="tabular-nums">{formatMinor(p.transaction?.refundedMinor ?? '0')}</dd>
              </div>
              <div>
                <dt className="text-fog">Disponible para reembolsar</dt>
                <dd className="tabular-nums">{formatMinor(p.refundableMinor)}</dd>
              </div>
              <div>
                <dt className="text-fog">ID del proveedor (pago)</dt>
                <dd className="break-all font-mono text-[13px]">
                  {p.transaction?.externalPaymentId ?? '—'}
                </dd>
              </div>
              <div>
                <dt className="text-fog">Costo del proveedor</dt>
                <dd className="tabular-nums">
                  {p.transaction?.providerFeeMinor
                    ? formatMinor(p.transaction.providerFeeMinor)
                    : 'No informado'}
                </dd>
              </div>
            </dl>
            <div className="mt-5 border-t border-cloud pt-4">
              <PaymentActions
                intentId={p.id}
                refundableMinor={p.refundableMinor}
                canRefund={canRefund}
                returnId={/^[0-9a-f-]{36}$/.test(returnId ?? '') ? returnId : undefined}
              />
            </div>
          </Card>

          <section aria-labelledby="reembolsos">
            <h2 id="reembolsos" className="mb-3 text-lg font-semibold">
              Reembolsos
            </h2>
            <DataTable
              caption="Reembolsos del pago"
              rows={p.refunds}
              rowKey={(r) => r.id}
              empty={<p>Sin reembolsos.</p>}
              columns={[
                { key: 'd', header: 'Fecha', cell: (r) => fmt(r.createdAt) },
                {
                  key: 'a',
                  header: 'Importe',
                  className: 'tabular-nums',
                  cell: (r) => formatMinor(r.amountMinor),
                },
                { key: 'm', header: 'Motivo', cell: (r) => r.reason },
                {
                  key: 's',
                  header: 'Estado',
                  cell: (r) => (
                    <StatusBadge tone={r.status === 'COMPLETED' ? 'ok' : 'err'}>
                      {r.status === 'COMPLETED' ? 'Completado' : 'Fallido'}
                    </StatusBadge>
                  ),
                },
              ]}
            />
          </section>

          <section aria-labelledby="casos">
            <h2 id="casos" className="mb-3 text-lg font-semibold">
              Casos de conciliación
            </h2>
            <DataTable
              caption="Casos de este pago"
              rows={p.cases}
              rowKey={(c) => c.id}
              empty={<p>Sin casos.</p>}
              columns={[
                { key: 't', header: 'Tipo', cell: (c) => RECONCILIATION_TYPE_LABELS[c.type] },
                { key: 'd', header: 'Fecha', cell: (c) => fmt(c.createdAt) },
                {
                  key: 's',
                  header: 'Estado',
                  cell: (c) =>
                    c.status === 'OPEN' ? (
                      <StatusBadge tone="warn">Abierto</StatusBadge>
                    ) : (
                      <span className="text-[13px] text-steel">Resuelto: {c.resolution}</span>
                    ),
                },
                {
                  key: 'a',
                  header: 'Acción',
                  cell: (c) =>
                    c.status === 'OPEN' && canRefund ? <ResolveCaseButton caseId={c.id} /> : null,
                },
              ]}
            />
          </section>

          <section aria-labelledby="eventos">
            <h2 id="eventos" className="mb-3 text-lg font-semibold">
              Webhooks recientes de la cuenta
            </h2>
            <DataTable
              caption="Eventos recibidos del proveedor (sin cuerpo; solo huella y estado)"
              rows={p.webhookEvents}
              rowKey={(e) => e.id}
              empty={<p>Sin eventos.</p>}
              columns={[
                { key: 'd', header: 'Recibido', cell: (e) => fmt(e.receivedAt) },
                {
                  key: 'e',
                  header: 'Evento',
                  cell: (e) => <span className="font-mono text-[12px]">{e.eventId}</span>,
                },
                { key: 's', header: 'Estado', cell: (e) => e.status },
                { key: 'n', header: 'Nota', cell: (e) => e.note ?? '—' },
              ]}
            />
          </section>
        </div>

        <aside className="space-y-4">
          <Card>
            <h2 className="text-lg font-semibold">Pedido</h2>
            <p className="mt-2 flex items-center gap-2">
              <Link href={`/orders/${p.sellerOrderId}`} className="underline underline-offset-2">
                #{p.orderNumber}
              </Link>
              <OrderStatusBadge status={p.orderStatus} />
            </p>
            <p className="mt-2 text-[14px]">{p.buyer.name}</p>
            <p className="text-[14px] text-steel">{p.buyer.email}</p>
          </Card>
          <Card>
            <h2 className="text-lg font-semibold">Comisión</h2>
            {p.commission ? (
              <dl className="mt-2 space-y-1 text-[14px]">
                <div className="flex justify-between">
                  <dt className="text-steel">Estado</dt>
                  <dd>
                    <CommissionStatusBadge status={p.commission.status} />
                  </dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-steel">Base</dt>
                  <dd className="tabular-nums">{formatMinor(p.commission.baseMinor)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-steel">Tasa efectiva</dt>
                  <dd className="tabular-nums">{pct(p.commission.rateBps)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-steel">Comisión</dt>
                  <dd className="tabular-nums">{formatMinor(p.commission.feeMinor)}</dd>
                </div>
                <div className="flex justify-between">
                  <dt className="text-steel">Revertida</dt>
                  <dd className="tabular-nums">{formatMinor(p.commission.reversedMinor)}</dd>
                </div>
              </dl>
            ) : (
              <p className="mt-2 text-[14px] text-steel">Aún no se calculó.</p>
            )}
          </Card>
        </aside>
      </div>
    </>
  );
}
