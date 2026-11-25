import type { Metadata } from 'next';
import Link from 'next/link';
import {
  formatMinor,
  SELLER_ORDER_STATUS_LABELS,
  type BuyerOrderRowDto,
} from '@marketplace/contracts';
import {
  DataTable,
  EmptyState,
  OrderStatusBadge,
  Pagination,
  buttonClasses,
} from '@marketplace/ui';
import { fmtDate } from '../../../components/order-parts';
import { requireBuyer, serverApi } from '../../../lib/api';
import { buildHref } from '../../../lib/catalog';

export const metadata: Metadata = { title: 'Mis pedidos', robots: { index: false } };

type SearchParams = Promise<{ status?: string; page?: string }>;

export default async function OrdersPage({ searchParams }: { searchParams: SearchParams }) {
  await requireBuyer('/cuenta/pedidos');
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const result = await (
    await serverApi()
  ).buyer.orders({ page, pageSize: 10, ...(sp.status ? { status: sp.status } : {}) });

  return (
    <div className="mx-auto max-w-[900px] px-4 py-10 sm:px-6">
      <h1 className="text-[32px] font-semibold leading-tight">Mis pedidos</h1>
      <p className="mt-1 mb-6 text-steel">
        Un pedido por vendedor: cada uno tiene su propio pago, despacho y seguimiento.
      </p>
      <form method="get" role="search" className="mb-4 flex flex-wrap items-end gap-3">
        <div>
          <label htmlFor="status" className="mb-1 block text-sm font-medium">
            Estado
          </label>
          <select
            id="status"
            name="status"
            defaultValue={sp.status ?? ''}
            className="block rounded-input border border-mist bg-snow px-3.5 py-2.5"
          >
            <option value="">Todos</option>
            {Object.entries(SELLER_ORDER_STATUS_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={buttonClasses('secondary')}>
          Filtrar
        </button>
      </form>
      <DataTable<BuyerOrderRowDto>
        caption="Mis pedidos"
        rows={result.data}
        rowKey={(o) => o.id}
        empty={
          <EmptyState
            title={sp.status ? 'Ningún pedido con ese estado' : 'Aún no tienes pedidos'}
            description="Cuando confirmes una compra, tus pedidos aparecerán aquí."
            action={
              <Link href="/buscar" className={buttonClasses('primary')}>
                Explorar productos
              </Link>
            }
          />
        }
        columns={[
          {
            key: 'num',
            header: 'Pedido',
            cell: (o) => (
              <Link
                href={`/cuenta/pedidos/${o.id}`}
                className="font-medium underline-offset-2 hover:underline"
              >
                #{o.number}
              </Link>
            ),
          },
          { key: 'merchant', header: 'Vendedor', cell: (o) => o.merchantName },
          { key: 'date', header: 'Fecha', cell: (o) => fmtDate(o.createdAt) },
          { key: 'items', header: 'Unidades', className: 'tabular-nums', cell: (o) => o.itemCount },
          {
            key: 'total',
            header: 'Total',
            className: 'tabular-nums',
            cell: (o) => formatMinor(o.totalMinor),
          },
          { key: 'status', header: 'Estado', cell: (o) => <OrderStatusBadge status={o.status} /> },
        ]}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/cuenta/pedidos', { status: sp.status, page: p })}
      />
    </div>
  );
}
