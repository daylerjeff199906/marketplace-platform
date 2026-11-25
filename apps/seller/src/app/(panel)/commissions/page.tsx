import type { Metadata } from 'next';
import Link from 'next/link';
import { formatMinor, type CommissionDto } from '@marketplace/contracts';
import {
  Alert,
  CommissionStatusBadge,
  DataTable,
  EmptyState,
  PageHeader,
  Pagination,
} from '@marketplace/ui';
import { buildHref } from '../../../lib/catalog';
import { serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Comisiones' };

type SearchParams = Promise<{ page?: string }>;

const pct = (bps: number) => `${(bps / 100).toFixed(2).replace('.', ',')} %`;

export default async function CommissionsPage({ searchParams }: { searchParams: SearchParams }) {
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const result = await (await serverApi()).seller.commissions({ page, pageSize: 20 });
  return (
    <>
      <PageHeader
        title="Comisiones"
        description="Comisión de la plataforma por cada pedido, con la regla que se aplicó al venderlo."
        breadcrumb={[{ label: 'Ventas' }, { label: 'Comisiones' }]}
      />
      <Alert tone="info" className="mb-4">
        La regla se congela al calcular la comisión: si la plataforma cambia la tasa después, tus
        pedidos anteriores no se modifican. Si se reembolsa un pedido, la comisión se revierte en la
        misma proporción.
      </Alert>
      <DataTable<CommissionDto>
        caption="Comisiones de mi comercio"
        rows={result.data}
        rowKey={(c) => c.id}
        empty={
          <EmptyState
            title="Aún no hay comisiones"
            description="Se calculan cuando un comprador inicia el pago de un pedido tuyo."
          />
        }
        columns={[
          {
            key: 'order',
            header: 'Pedido',
            cell: (c) => (
              <Link
                href={`/orders/${c.sellerOrderId}`}
                className="font-medium underline-offset-2 hover:underline"
              >
                #{c.orderNumber}
              </Link>
            ),
          },
          {
            key: 'base',
            header: 'Base (sin envío)',
            className: 'tabular-nums',
            cell: (c) => formatMinor(c.baseMinor),
          },
          {
            key: 'rate',
            header: 'Tasa aplicada',
            className: 'tabular-nums',
            cell: (c) => pct(c.rateBps),
          },
          { key: 'scope', header: 'Regla', cell: (c) => c.ruleScope },
          {
            key: 'fee',
            header: 'Comisión',
            className: 'tabular-nums',
            cell: (c) => formatMinor(c.feeMinor),
          },
          {
            key: 'rev',
            header: 'Revertida',
            className: 'tabular-nums',
            cell: (c) => (BigInt(c.reversedMinor) > 0n ? formatMinor(c.reversedMinor) : '—'),
          },
          {
            key: 'status',
            header: 'Estado',
            cell: (c) => <CommissionStatusBadge status={c.status} />,
          },
        ]}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/commissions', { page: p })}
      />
    </>
  );
}
