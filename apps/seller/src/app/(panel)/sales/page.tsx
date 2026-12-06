import type { Metadata } from 'next';
import Link from 'next/link';
import {
  SALE_PAYMENT_METHODS,
  SALE_PAYMENT_METHOD_LABELS,
  SALE_STATUS_LABELS,
  formatMinor,
  type SaleDto,
  type SalePaymentMethodValue,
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
  FilterInput,
} from '@marketplace/ui';
import { requireMerchant, serverApi } from '../../../lib/api';
import { buildHref } from '../../../lib/catalog';

export const metadata: Metadata = { title: 'Ventas directas' };

type SearchParams = Promise<{
  status?: string;
  method?: string;
  from?: string;
  to?: string;
  customerId?: string;
  page?: string;
}>;

const dateLabel = (iso: string) =>
  new Date(`${iso}T00:00:00`).toLocaleDateString('es-PE', { dateStyle: 'medium' });
const isDay = (v: string | undefined) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : undefined);

export default async function SalesPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const status = sp.status === 'COMPLETED' || sp.status === 'CANCELED' ? sp.status : undefined;
  const method = SALE_PAYMENT_METHODS.find((m) => m === sp.method);
  const from = isDay(sp.from);
  const to = isDay(sp.to);
  const customerId = /^[0-9a-f-]{36}$/i.test(sp.customerId ?? '') ? sp.customerId : undefined;
  const { merchant } = await requireMerchant();
  const result = await (
    await serverApi()
  ).seller.sales({
    page,
    pageSize: 25,
    ...(status ? { status } : {}),
    ...(method ? { method } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(customerId ? { customerId } : {}),
  });
  const canWrite = merchant.myPermissions.includes('sales:write');
  const hasFilters = Boolean(status || method || from || to || customerId);

  return (
    <>
      <PageHeader
        title="Ventas directas"
        description="Las ventas que registras tú: mostrador, WhatsApp o redes. Cada venta descuenta de tu inventario; si te equivocas, la anulas y el stock vuelve."
        breadcrumb={[{ label: 'Ventas' }, { label: 'Ventas directas' }]}
        actions={
          canWrite ? (
            <Link href="/sales/new" className={buttonClasses('primary')}>
              Nueva venta
            </Link>
          ) : null
        }
      />
      {!canWrite ? (
        <Alert tone="info" className="mb-4">
          Tu rol permite consultar ventas; no registrarlas.
        </Alert>
      ) : null}

      <section aria-label="Resumen" className="mb-4 grid gap-3 text-sm md:grid-cols-4">
        <div className="rounded-panel border border-cloud bg-snow px-4 py-3">
          <p className="text-steel">Total vendido{hasFilters ? ' (según filtros)' : ''}</p>
          <p className="text-xl font-semibold tabular-nums">
            {formatMinor(result.summary.totalMinor)}
          </p>
          <p className="text-[13px] text-fog">{result.summary.count} ventas registradas</p>
        </div>
        {result.summary.byMethod.slice(0, 3).map((g) => (
          <div key={g.method} className="rounded-panel border border-cloud bg-snow px-4 py-3">
            <p className="text-steel">{SALE_PAYMENT_METHOD_LABELS[g.method]}</p>
            <p className="text-xl font-semibold tabular-nums">{formatMinor(g.totalMinor)}</p>
            <p className="text-[13px] text-fog">{g.count} ventas</p>
          </div>
        ))}
      </section>

      <FilterBar hidden={{ customerId }} clearHref={hasFilters ? '/sales' : undefined}>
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
        <FilterSelect
          name="method"
          label="Medio de pago"
          defaultValue={method}
          options={SALE_PAYMENT_METHODS.map((m) => ({
            value: m,
            label: SALE_PAYMENT_METHOD_LABELS[m],
          }))}
        />
        <FilterSelect
          name="status"
          label="Estado"
          defaultValue={status}
          options={[
            { value: 'COMPLETED', label: 'Registradas' },
            { value: 'CANCELED', label: 'Anuladas' },
          ]}
        />
      </FilterBar>

      <DataTable<SaleDto>
        caption="Ventas directas"
        rows={result.data}
        rowKey={(s) => s.id}
        empty={
          <EmptyState
            title={hasFilters ? 'Ninguna venta coincide' : 'Aún no registras ventas'}
            description={
              hasFilters
                ? 'Prueba con otros filtros.'
                : 'Registra tu primera venta: el inventario se descuenta solo y queda tu historial.'
            }
            action={
              canWrite && !hasFilters ? (
                <Link href="/sales/new" className={buttonClasses('primary')}>
                  Nueva venta
                </Link>
              ) : undefined
            }
          />
        }
        columns={[
          { key: 'number', header: 'N.°', className: 'tabular-nums', cell: (s) => s.number },
          { key: 'date', header: 'Fecha', cell: (s) => dateLabel(s.soldOn) },
          { key: 'customer', header: 'Cliente', cell: (s) => s.customer?.name ?? 'Sin cliente' },
          {
            key: 'method',
            header: 'Pago',
            cell: (s) => SALE_PAYMENT_METHOD_LABELS[s.paymentMethod as SalePaymentMethodValue],
          },
          { key: 'items', header: 'Líneas', className: 'tabular-nums', cell: (s) => s.itemCount },
          {
            key: 'total',
            header: 'Total',
            className: 'tabular-nums',
            cell: (s) => formatMinor(s.totalMinor),
          },
          {
            key: 'status',
            header: 'Estado',
            cell: (s) => (
              <StatusBadge tone={s.status === 'COMPLETED' ? 'ok' : 'warn'}>
                {SALE_STATUS_LABELS[s.status]}
              </StatusBadge>
            ),
          },
          {
            key: 'actions',
            header: 'Acciones',
            cell: (s) => (
              <Link href={`/sales/${s.id}`} className={buttonClasses('secondary', 'sm')}>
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
        hrefFor={(p) => buildHref('/sales', { status, method, from, to, customerId, page: p })}
      />
    </>
  );
}
