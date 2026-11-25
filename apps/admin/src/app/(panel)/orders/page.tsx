import type { Metadata } from 'next';
import Link from 'next/link';
import {
  SELLER_ORDER_STATUS_LABELS,
  formatMinor,
  type AdminOrderRowDto,
} from '@marketplace/contracts';
import {
  Alert,
  DataTable,
  EmptyState,
  OrderStatusBadge,
  PageHeader,
  Pagination,
  buttonClasses,
} from '@marketplace/ui';
import { buildHref, requireAdmin, serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Pedidos' };

type SearchParams = Promise<{
  status?: string;
  q?: string;
  delayed?: string;
  refunded?: string;
  partial?: string;
  minTotal?: string;
  maxTotal?: string;
  from?: string;
  to?: string;
  page?: string;
}>;

const selectClasses = 'block rounded-input border border-mist bg-snow px-3.5 py-2.5';
const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

export default async function AdminOrdersPage({ searchParams }: { searchParams: SearchParams }) {
  await requireAdmin();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const filters = {
    status: sp.status,
    q: sp.q,
    delayed: sp.delayed,
    refunded: sp.refunded,
    partial: sp.partial,
    minTotal: sp.minTotal,
    maxTotal: sp.maxTotal,
    from: sp.from,
    to: sp.to,
  };
  const hasFilters = Object.values(filters).some(Boolean);
  const result = await (await serverApi()).admin.orders({ ...filters, page, pageSize: 20 });

  return (
    <>
      <PageHeader
        title="Pedidos"
        description="Pedidos por vendedor (SellerOrder). Vista de solo lectura: el estado «Pagado» solo lo fija una confirmación real del proveedor de pagos."
        breadcrumb={[{ label: 'Operaciones' }, { label: 'Pedidos' }]}
        actions={
          <Link href="/checkouts" className={buttonClasses('secondary')}>
            Ver checkouts
          </Link>
        }
      />
      <Alert tone="info" className="mb-4">
        Un pedido pasa a «Pagado» solo cuando la API verifica el pago con el proveedor. Revisa los
        cobros en Finanzas → Pagos.
      </Alert>
      <form
        method="get"
        role="search"
        className="mb-4 flex flex-wrap items-end gap-3 rounded-panel border border-cloud bg-snow p-4"
      >
        <div className="min-w-[220px] flex-1">
          <label htmlFor="q" className="mb-1 block text-sm font-medium">
            Buscar
          </label>
          <input
            id="q"
            name="q"
            defaultValue={sp.q ?? ''}
            placeholder="N.º de pedido, comercio o correo del comprador"
            className={`${selectClasses} w-full`}
          />
        </div>
        <div>
          <label htmlFor="status" className="mb-1 block text-sm font-medium">
            Estado
          </label>
          <select
            id="status"
            name="status"
            defaultValue={sp.status ?? ''}
            className={selectClasses}
          >
            <option value="">Todos</option>
            {Object.entries(SELLER_ORDER_STATUS_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="from" className="mb-1 block text-sm font-medium">
            Desde
          </label>
          <input
            id="from"
            name="from"
            type="date"
            defaultValue={sp.from ?? ''}
            className={selectClasses}
          />
        </div>
        <div>
          <label htmlFor="to" className="mb-1 block text-sm font-medium">
            Hasta
          </label>
          <input
            id="to"
            name="to"
            type="date"
            defaultValue={sp.to ?? ''}
            className={selectClasses}
          />
        </div>
        <div>
          <label htmlFor="minTotal" className="mb-1 block text-sm font-medium">
            Importe mín. (S/)
          </label>
          <input
            id="minTotal"
            name="minTotal"
            inputMode="decimal"
            defaultValue={sp.minTotal ?? ''}
            className={`${selectClasses} w-32`}
          />
        </div>
        <div>
          <label htmlFor="maxTotal" className="mb-1 block text-sm font-medium">
            Importe máx. (S/)
          </label>
          <input
            id="maxTotal"
            name="maxTotal"
            inputMode="decimal"
            defaultValue={sp.maxTotal ?? ''}
            className={`${selectClasses} w-32`}
          />
        </div>
        <fieldset className="flex flex-wrap items-center gap-4 pb-2.5 text-sm">
          <legend className="sr-only">Condiciones</legend>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              name="delayed"
              value="true"
              defaultChecked={sp.delayed === 'true'}
            />
            Con retraso de despacho
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              name="refunded"
              value="true"
              defaultChecked={sp.refunded === 'true'}
            />
            Con reembolso
          </label>
          <label className="flex items-center gap-2">
            <input
              type="checkbox"
              name="partial"
              value="true"
              defaultChecked={sp.partial === 'true'}
            />
            Checkout con pago parcial
          </label>
        </fieldset>
        <button type="submit" className={buttonClasses('primary')}>
          Filtrar
        </button>
        {hasFilters ? (
          <Link href="/orders" className={buttonClasses('ghost')}>
            Limpiar
          </Link>
        ) : null}
      </form>
      <DataTable<AdminOrderRowDto>
        caption="Pedidos"
        rows={result.data}
        rowKey={(o) => o.id}
        empty={
          <EmptyState
            title={hasFilters ? 'Ningún pedido coincide' : 'Aún no hay pedidos'}
            description="Aparecerán cuando un comprador confirme un checkout."
          />
        }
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
          { key: 'b', header: 'Comprador', cell: (o) => o.buyerName },
          { key: 'd', header: 'Fecha', cell: (o) => fmt(o.createdAt) },
          { key: 'i', header: 'Unid.', className: 'tabular-nums', cell: (o) => o.itemCount },
          {
            key: 't',
            header: 'Total',
            className: 'tabular-nums',
            cell: (o) => formatMinor(o.totalMinor),
          },
          { key: 's', header: 'Estado', cell: (o) => <OrderStatusBadge status={o.status} /> },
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
