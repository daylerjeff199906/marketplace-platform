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
  FilterBar,
  FilterSelect,
  FilterInput,
  FilterCheck,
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
        <FilterBar>
          <FilterSelect
            name="status"
            label="Estado"
            defaultValue={sp.status}
            options={[
              { value: 'PAID', label: 'Pagado' },
              { value: 'PREPARING', label: 'En preparación' },
              { value: 'SHIPPED', label: 'Despachado' },
              { value: 'DELIVERED', label: 'Entregado' },
            ]}
          />
          <FilterInput
            name="carrier"
            label="Transportista"
            placeholder="Transportista, ej. Olva"
            defaultValue={sp.carrier}
            className="w-44"
          />
          <FilterCheck
            name="noTracking"
            label="Despachado sin tracking"
            defaultChecked={sp.noTracking === 'true'}
          />
        </FilterBar>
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
