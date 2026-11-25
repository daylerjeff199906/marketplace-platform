import type { Metadata } from 'next';
import Link from 'next/link';
import { PlatformPermission, type AdminShipmentRowDto } from '@marketplace/contracts';
import {
  Alert,
  DataTable,
  EmptyState,
  OrderStatusBadge,
  PageHeader,
  Pagination,
  StatusBadge,
  buttonClasses,
} from '@marketplace/ui';
import { buildHref, can, requireAdmin, serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Despachos' };

type SearchParams = Promise<{
  status?: string;
  delayed?: string;
  noTracking?: string;
  carrier?: string;
  page?: string;
}>;
const selectClasses = 'block rounded-input border border-mist bg-snow px-3.5 py-2.5';
const fmt = (iso: string | null) =>
  iso ? new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' }) : '—';

export default async function ShipmentsPage({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireAdmin();
  if (!can(me, PlatformPermission.SHIPMENTS_READ)) {
    return (
      <Alert tone="warn" title="Sin permiso">
        Tu rol no puede consultar despachos.
      </Alert>
    );
  }
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const delayed = sp.delayed === 'true';
  const result = await (
    await serverApi()
  ).admin.shipments({
    page,
    pageSize: 20,
    ...(delayed ? { delayed: 'true' as const } : sp.status ? { status: sp.status } : {}),
    ...(sp.noTracking === 'true' ? { noTracking: 'true' as const } : {}),
    ...(sp.carrier ? { carrier: sp.carrier } : {}),
  });
  return (
    <>
      <PageHeader
        title="Despachos"
        description="Pedidos pagados y su avance logístico. «Con retraso» = pagado y sin despachar pasado el plazo operativo."
        breadcrumb={[{ label: 'Operaciones' }, { label: 'Despachos' }]}
        actions={
          <Link
            href={delayed ? '/shipments' : '/shipments?delayed=true'}
            className={buttonClasses('secondary')}
          >
            {delayed ? 'Ver todos' : 'Solo con retraso'}
          </Link>
        }
      />
      {!delayed ? (
        <form
          method="get"
          role="search"
          className="mb-4 flex flex-wrap items-end gap-3 rounded-panel border border-cloud bg-snow p-4"
        >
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
              <option value="PAID">Pagado</option>
              <option value="PREPARING">En preparación</option>
              <option value="SHIPPED">Despachado</option>
              <option value="DELIVERED">Entregado</option>
            </select>
          </div>
          <div>
            <label htmlFor="carrier" className="mb-1 block text-sm font-medium">
              Transportista
            </label>
            <input
              id="carrier"
              name="carrier"
              defaultValue={sp.carrier ?? ''}
              placeholder="Ej. Olva"
              className={selectClasses}
            />
          </div>
          <label className="flex items-center gap-2 pb-2.5 text-sm">
            <input
              type="checkbox"
              name="noTracking"
              value="true"
              defaultChecked={sp.noTracking === 'true'}
            />
            Excepción: despachado sin tracking
          </label>
          <button type="submit" className={buttonClasses('primary')}>
            Filtrar
          </button>
        </form>
      ) : null}
      <DataTable<AdminShipmentRowDto>
        caption="Despachos"
        rows={result.data}
        rowKey={(r) => r.sellerOrderId}
        empty={
          <EmptyState
            title="Sin despachos"
            description="Aparecerán cuando un pedido esté pagado."
          />
        }
        columns={[
          {
            key: 'n',
            header: 'Pedido',
            cell: (r) => (
              <Link
                href={`/orders/${r.sellerOrderId}`}
                className="font-medium underline-offset-2 hover:underline"
              >
                #{r.orderNumber}
              </Link>
            ),
          },
          { key: 'm', header: 'Comercio', cell: (r) => r.merchantName },
          {
            key: 's',
            header: 'Estado',
            cell: (r) => (
              <span className="flex flex-wrap items-center gap-1.5">
                <OrderStatusBadge status={r.status} />
                {r.delayed ? <StatusBadge tone="err">Con retraso</StatusBadge> : null}
              </span>
            ),
          },
          { key: 'p', header: 'Pagado', cell: (r) => fmt(r.paidAt) },
          {
            key: 'c',
            header: 'Transportista',
            cell: (r) =>
              r.carrier ? `${r.carrier}${r.trackingCode ? ` · ${r.trackingCode}` : ''}` : '—',
          },
          { key: 'h', header: 'Despachado', cell: (r) => fmt(r.shippedAt) },
          { key: 'e', header: 'Entregado', cell: (r) => fmt(r.deliveredAt) },
        ]}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) =>
          buildHref('/shipments', {
            status: sp.status,
            delayed: sp.delayed,
            noTracking: sp.noTracking,
            carrier: sp.carrier,
            page: p,
          })
        }
      />
    </>
  );
}
