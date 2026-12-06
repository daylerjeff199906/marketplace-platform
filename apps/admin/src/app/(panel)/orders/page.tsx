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
  FilterBar,
  FilterSearch,
  FilterSelect,
  FilterInput,
  FilterCheck,
  optionsFrom,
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
      <FilterBar clearHref={hasFilters ? '/orders' : undefined}>
        <FilterSearch
          placeholder="Buscar por n.º de pedido, comercio o correo del comprador"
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
          defaultValue={sp.from}
          className="w-32"
        />
        <FilterInput
          name="to"
          type="date"
          label="Hasta"
          prefix="Hasta"
          defaultValue={sp.to}
          className="w-32"
        />
        <FilterInput
          name="minTotal"
          label="Importe mínimo (S/)"
          prefix="Mín. S/"
          placeholder="0"
          inputMode="decimal"
          defaultValue={sp.minTotal}
          className="w-16"
        />
        <FilterInput
          name="maxTotal"
          label="Importe máximo (S/)"
          prefix="Máx. S/"
          placeholder="0"
          inputMode="decimal"
          defaultValue={sp.maxTotal}
          className="w-16"
        />
        <FilterCheck
          name="delayed"
          label="Con retraso de despacho"
          defaultChecked={sp.delayed === 'true'}
        />
        <FilterCheck
          name="refunded"
          label="Con reembolso"
          defaultChecked={sp.refunded === 'true'}
        />
        <FilterCheck name="partial" label="Pago parcial" defaultChecked={sp.partial === 'true'} />
      </FilterBar>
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
