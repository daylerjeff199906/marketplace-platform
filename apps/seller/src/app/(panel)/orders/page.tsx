import type { Metadata } from 'next';
import Link from 'next/link';
import {
  SELLER_ORDER_STATUS_LABELS,
  formatMinor,
  type SellerOrderRowDto,
} from '@marketplace/contracts';
import {
  Alert,
  DataTable,
  EmptyState,
  OrderStatusBadge,
  PageHeader,
  Pagination,
  buttonClasses,
  FilterBar,
  FilterSearch,
  FilterSelect,
  FilterInput,
  optionsFrom,
} from '@marketplace/ui';
import { buildHref } from '../../../lib/catalog';
import { serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Pedidos' };

type SearchParams = Promise<{
  status?: string;
  q?: string;
  page?: string;
  from?: string;
  to?: string;
}>;

const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

export default async function OrdersPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const isDay = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);
  const from = isDay(sp.from);
  const to = isDay(sp.to);
  const filters = { status: sp.status, q: sp.q, from, to };
  const hasFilters = Boolean(sp.status || sp.q || from || to);
  const result = await (
    await serverApi()
  ).seller.orders({
    ...(sp.status ? { status: sp.status } : {}),
    ...(sp.q ? { q: sp.q } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    page,
    pageSize: 20,
  });

  return (
    <>
      <PageHeader
        title="Pedidos"
        description="Cada pedido contiene solo artículos de tu comercio. Prepáralo y despáchalo cuando esté pagado."
        breadcrumb={[{ label: 'Ventas' }, { label: 'Pedidos' }]}
        actions={
          <Link href="/settings/shipping" className={buttonClasses('secondary')}>
            Tarifas de envío
          </Link>
        }
      />
      <Alert tone="info" className="mb-4">
        Un pedido pasa a «Pagado» solo cuando el pago se confirma con el proveedor; hasta entonces
        no puedes prepararlo ni verás los datos de entrega del comprador.
      </Alert>
      <FilterBar clearHref={hasFilters ? '/orders' : undefined}>
        <FilterSearch
          label="N.º de pedido"
          placeholder="N.º de pedido, ej. 1042"
          inputMode="numeric"
          defaultValue={sp.q}
        />
        <FilterSelect
          name="status"
          label="Estado"
          defaultValue={sp.status}
          options={optionsFrom(SELLER_ORDER_STATUS_LABELS)}
        />
        <FilterInput
          name="from"
          type="date"
          label="Desde"
          prefix="Desde"
          defaultValue={from}
          className="w-32"
        />
        <FilterInput
          name="to"
          type="date"
          label="Hasta"
          prefix="Hasta"
          defaultValue={to}
          className="w-32"
        />
      </FilterBar>
      <DataTable<SellerOrderRowDto>
        caption="Pedidos de mi comercio"
        rows={result.data}
        rowKey={(o) => o.id}
        empty={
          <EmptyState
            title={hasFilters ? 'Ningún pedido coincide con los filtros' : 'Aún no tienes pedidos'}
            description={
              hasFilters
                ? 'Prueba con otros criterios.'
                : 'Cuando un comprador confirme una compra de tus productos, aparecerá aquí.'
            }
          />
        }
        columns={[
          {
            key: 'num',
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
          { key: 'date', header: 'Fecha', cell: (o) => fmt(o.createdAt) },
          { key: 'dest', header: 'Destino', cell: (o) => o.department },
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
        hrefFor={(p) => buildHref('/orders', { ...filters, page: p })}
      />
    </>
  );
}
