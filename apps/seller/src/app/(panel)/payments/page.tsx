import type { Metadata } from 'next';
import Link from 'next/link';
import { formatMinor, type SellerPaymentRowDto } from '@marketplace/contracts';
import {
  Alert,
  DataTable,
  EmptyState,
  OrderStatusBadge,
  PageHeader,
  Pagination,
  PaymentStatusBadge,
} from '@marketplace/ui';
import { buildHref } from '../../../lib/catalog';
import { serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Pagos' };

type SearchParams = Promise<{ page?: string }>;

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

export default async function PaymentsPage({ searchParams }: { searchParams: SearchParams }) {
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const result = await (await serverApi()).seller.payments({ page, pageSize: 20 });
  return (
    <>
      <PageHeader
        title="Pagos"
        description="Cobros de tus pedidos, con la comisión de la plataforma y el importe esperado."
        breadcrumb={[{ label: 'Ventas' }, { label: 'Pagos' }]}
      />
      <Alert tone="info" className="mb-4">
        El «importe esperado» es el cobro menos la comisión de la plataforma, antes de costos del
        proveedor de pagos, impuestos y retenciones. No es un saldo disponible ni una transferencia
        confirmada: el dinero se acredita en tu cuenta del proveedor.
      </Alert>
      <DataTable<SellerPaymentRowDto>
        caption="Pagos de mi comercio"
        rows={result.data}
        rowKey={(p) => p.intentId}
        empty={
          <EmptyState
            title="Aún no hay pagos"
            description="Cuando un comprador intente pagar un pedido tuyo, aparecerá aquí."
          />
        }
        columns={[
          {
            key: 'order',
            header: 'Pedido',
            cell: (p) => (
              <Link
                href={`/orders/${p.sellerOrderId}`}
                className="font-medium underline-offset-2 hover:underline"
              >
                #{p.orderNumber}
              </Link>
            ),
          },
          { key: 'date', header: 'Fecha', cell: (p) => fmt(p.createdAt) },
          {
            key: 'gross',
            header: 'Cobrado',
            className: 'tabular-nums',
            cell: (p) => formatMinor(p.amountMinor),
          },
          {
            key: 'fee',
            header: 'Comisión',
            className: 'tabular-nums',
            cell: (p) => formatMinor(p.marketplaceFeeMinor),
          },
          {
            key: 'net',
            header: 'Importe esperado',
            className: 'tabular-nums',
            cell: (p) => formatMinor(p.expectedNetMinor),
          },
          {
            key: 'refund',
            header: 'Reembolsado',
            className: 'tabular-nums',
            cell: (p) => (BigInt(p.refundedMinor) > 0n ? formatMinor(p.refundedMinor) : '—'),
          },
          { key: 'status', header: 'Pago', cell: (p) => <PaymentStatusBadge status={p.status} /> },
          {
            key: 'order-status',
            header: 'Pedido',
            cell: (p) => <OrderStatusBadge status={p.orderStatus} />,
          },
        ]}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/payments', { page: p })}
      />
    </>
  );
}
