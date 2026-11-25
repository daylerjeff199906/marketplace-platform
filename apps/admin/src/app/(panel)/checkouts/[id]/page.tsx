import type { Metadata } from 'next';
import Link from 'next/link';
import { notFound } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import { formatMinor } from '@marketplace/contracts';
import {
  Card,
  CheckoutStatusBadge,
  DataTable,
  OrderStatusBadge,
  PageHeader,
} from '@marketplace/ui';
import { requireAdmin, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Detalle del checkout' };

type Props = { params: Promise<{ id: string }> };
const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

export default async function AdminCheckoutDetail({ params }: Props) {
  const { id } = await params;
  await requireAdmin();
  let checkout;
  try {
    checkout = await (await serverApi()).admin.checkout(id);
  } catch (e) {
    if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
    throw e;
  }
  const paid = checkout.orders.filter(
    (o) => !['PENDING_PAYMENT', 'CANCELED', 'EXPIRED'].includes(o.status),
  ).length;
  return (
    <>
      <PageHeader
        title={`Checkout ${checkout.id.slice(0, 8)}…`}
        description={`${checkout.buyer.name} · ${checkout.buyer.email} · creado ${fmt(checkout.createdAt)}`}
        breadcrumb={[
          { label: 'Checkouts', href: '/checkouts' },
          { label: checkout.id.slice(0, 8) },
        ]}
        actions={<CheckoutStatusBadge status={checkout.status} />}
      />
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1fr)_320px]">
        <DataTable
          caption="Pedidos del checkout"
          rows={checkout.orders}
          rowKey={(o) => o.id}
          empty={<p>Sin pedidos</p>}
          columns={[
            {
              key: 'n',
              header: 'Pedido',
              cell: (o) => (
                <Link
                  href={`/orders/${o.id}`}
                  className="font-medium underline-offset-2 hover:underline"
                >
                  #{o.number}
                </Link>
              ),
            },
            { key: 'm', header: 'Comercio', cell: (o) => o.merchant.name },
            {
              key: 'sub',
              header: 'Productos',
              className: 'tabular-nums',
              cell: (o) => formatMinor(o.subtotalMinor),
            },
            {
              key: 'sh',
              header: 'Envío',
              className: 'tabular-nums',
              cell: (o) => formatMinor(o.shippingMinor),
            },
            {
              key: 't',
              header: 'Total',
              className: 'tabular-nums',
              cell: (o) => formatMinor(o.totalMinor),
            },
            { key: 's', header: 'Estado', cell: (o) => <OrderStatusBadge status={o.status} /> },
          ]}
        />
        <aside className="space-y-4">
          <Card>
            <h2 className="text-lg font-semibold">Importes</h2>
            <dl className="mt-2 space-y-1 text-[14px]">
              <div className="flex justify-between">
                <dt className="text-steel">Productos</dt>
                <dd className="tabular-nums">{formatMinor(checkout.subtotalMinor)}</dd>
              </div>
              <div className="flex justify-between">
                <dt className="text-steel">Envío</dt>
                <dd className="tabular-nums">{formatMinor(checkout.shippingMinor)}</dd>
              </div>
              <div className="flex justify-between border-t border-cloud pt-2 text-base font-semibold">
                <dt>Total proyectado</dt>
                <dd className="tabular-nums">{formatMinor(checkout.totalMinor)}</dd>
              </div>
            </dl>
            <p className="mt-2 text-[12px] text-fog">
              Pagado: {paid} de {checkout.orders.length} pedidos. El total proyectado no es dinero
              cobrado.
            </p>
          </Card>
          <Card>
            <h2 className="text-lg font-semibold">Reserva</h2>
            <p className="mt-2 text-[14px]">Vence {fmt(checkout.expiresAt)}</p>
          </Card>
        </aside>
      </div>
    </>
  );
}
