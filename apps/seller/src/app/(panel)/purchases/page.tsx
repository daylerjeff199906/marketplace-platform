import type { Metadata } from 'next';
import Link from 'next/link';
import {
  PURCHASE_STATUS_LABELS,
  formatMinor,
  type PurchaseDto,
  type PurchaseStatusValue,
} from '@marketplace/contracts';
import {
  Alert,
  DataTable,
  EmptyState,
  PageHeader,
  Pagination,
  StatusBadge,
  buttonClasses,
  FilterBar,
  FilterSelect,
} from '@marketplace/ui';
import { requireMerchant, serverApi } from '../../../lib/api';
import { buildHref } from '../../../lib/catalog';

export const metadata: Metadata = { title: 'Compras' };

type SearchParams = Promise<{ status?: string; supplierId?: string; page?: string }>;

const dateLabel = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('es-PE', { dateStyle: 'medium' });

export default async function PurchasesPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const status: PurchaseStatusValue | undefined =
    sp.status === 'RECEIVED' || sp.status === 'CANCELED' ? sp.status : undefined;
  const { merchant } = await requireMerchant();
  const api = await serverApi();
  const supplierId = /^[0-9a-f-]{36}$/i.test(sp.supplierId ?? '') ? sp.supplierId : undefined;
  const [result, suppliers] = await Promise.all([
    api.seller.purchases({
      page,
      pageSize: 25,
      ...(status ? { status } : {}),
      ...(supplierId ? { supplierId } : {}),
    }),
    api.seller.suppliers({ page: 1, pageSize: 100, archived: undefined }),
  ]);
  const canWrite = merchant.myPermissions.includes('purchases:write');
  const hasFilters = Boolean(status || supplierId);

  return (
    <>
      <PageHeader
        title="Compras"
        description="Lo que le compras a tus proveedores. Cada compra registrada suma a tu inventario; si te equivocas, la anulas y el stock se corrige."
        breadcrumb={[{ label: 'Catálogo' }, { label: 'Compras' }]}
      />
      {!canWrite ? (
        <Alert tone="info" className="mb-4">
          Tu rol permite consultar compras; solo propietarios, gerentes y bodega las registran.
        </Alert>
      ) : null}
      <div className="mb-4 flex flex-wrap items-end justify-between gap-3">
        <FilterBar clearHref={hasFilters ? '/purchases' : undefined}>
          <FilterSelect
            name="supplierId"
            label="Proveedor"
            defaultValue={supplierId}
            options={suppliers.data.map((s) => ({ value: s.id, label: s.name }))}
          />
          <FilterSelect
            name="status"
            label="Estado"
            defaultValue={status}
            options={[
              { value: 'RECEIVED', label: 'Recibidas' },
              { value: 'CANCELED', label: 'Anuladas' },
            ]}
          />
        </FilterBar>
        {canWrite ? (
          <Link href="/purchases/new" className={buttonClasses('primary')}>
            Nueva compra
          </Link>
        ) : null}
      </div>
      <DataTable<PurchaseDto>
        caption="Compras"
        rows={result.data}
        rowKey={(p) => p.id}
        empty={
          <EmptyState
            title={hasFilters ? 'Ninguna compra coincide' : 'Aún no registras compras'}
            description={
              hasFilters
                ? 'Prueba con otros filtros.'
                : 'Registra lo que te entrega tu proveedor para que tu inventario se actualice solo.'
            }
            action={
              canWrite && !hasFilters ? (
                <Link href="/purchases/new" className={buttonClasses('primary')}>
                  Nueva compra
                </Link>
              ) : undefined
            }
          />
        }
        columns={[
          { key: 'date', header: 'Fecha', cell: (p) => dateLabel(p.purchasedOn) },
          { key: 'ref', header: 'Documento', cell: (p) => p.reference ?? '—' },
          {
            key: 'supplier',
            header: 'Proveedor',
            cell: (p) => p.supplier?.name ?? 'Sin proveedor',
          },
          { key: 'items', header: 'Líneas', className: 'tabular-nums', cell: (p) => p.itemCount },
          {
            key: 'total',
            header: 'Total',
            className: 'tabular-nums',
            cell: (p) => formatMinor(p.totalMinor),
          },
          {
            key: 'status',
            header: 'Estado',
            cell: (p) => (
              <StatusBadge tone={p.status === 'RECEIVED' ? 'ok' : 'warn'}>
                {PURCHASE_STATUS_LABELS[p.status]}
              </StatusBadge>
            ),
          },
          {
            key: 'actions',
            header: 'Acciones',
            cell: (p) => (
              <Link href={`/purchases/${p.id}`} className={buttonClasses('secondary', 'sm')}>
                Ver detalle
              </Link>
            ),
          },
        ]}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/purchases', { status, supplierId, page: p })}
      />
    </>
  );
}
