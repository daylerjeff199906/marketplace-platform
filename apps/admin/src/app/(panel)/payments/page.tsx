import type { Metadata } from 'next';
import Link from 'next/link';
import {
  PAYMENT_STATUS_LABELS,
  PlatformPermission,
  formatMinor,
  type AdminPaymentRowDto,
} from '@marketplace/contracts';
import {
  Alert,
  DataTable,
  EmptyState,
  PageHeader,
  Pagination,
  PaymentStatusBadge,
  StatusBadge,
  buttonClasses,
} from '@marketplace/ui';
import { buildHref, can, requireAdmin, serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Pagos' };

type SearchParams = Promise<{ status?: string; q?: string; page?: string }>;

const selectClasses = 'block rounded-input border border-mist bg-snow px-3.5 py-2.5';
const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

export default async function AdminPaymentsPage({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireAdmin();
  if (!can(me, PlatformPermission.PAYMENTS_READ)) {
    return (
      <Alert tone="warn" title="Sin permiso">
        Tu rol no puede consultar pagos.
      </Alert>
    );
  }
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const filters = { status: sp.status, q: sp.q };
  const hasFilters = Boolean(sp.status || sp.q);
  const api = await serverApi();
  const [result, open] = await Promise.all([
    api.admin.payments({ ...filters, page, pageSize: 20 }),
    api.admin.reconciliationCases({ status: 'OPEN', pageSize: 1 }),
  ]);

  return (
    <>
      <PageHeader
        title="Pagos"
        description="Intentos de cobro por pedido. El estado «Aprobado» solo lo fija una confirmación verificada con el proveedor."
        breadcrumb={[{ label: 'Finanzas' }, { label: 'Pagos' }]}
        actions={
          <Link href="/payments/reconciliation" className={buttonClasses('secondary')}>
            Conciliación{open.meta.total > 0 ? ` (${open.meta.total})` : ''}
          </Link>
        }
      />
      {open.meta.total > 0 ? (
        <Alert tone="warn" title="Casos de conciliación abiertos" className="mb-4">
          Hay {open.meta.total} caso{open.meta.total === 1 ? '' : 's'} por revisar (pagos tardíos,
          importes o cuentas que no coinciden).{' '}
          <Link href="/payments/reconciliation" className="underline underline-offset-2">
            Revisar ahora
          </Link>
        </Alert>
      ) : null}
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
            placeholder="N.º de pedido, comercio o ID de cobro"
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
            {Object.entries(PAYMENT_STATUS_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={buttonClasses('primary')}>
          Filtrar
        </button>
        {hasFilters ? (
          <Link href="/payments" className={buttonClasses('ghost')}>
            Limpiar
          </Link>
        ) : null}
      </form>
      <DataTable<AdminPaymentRowDto>
        caption="Pagos"
        rows={result.data}
        rowKey={(p) => p.intentId}
        empty={
          <EmptyState
            title={hasFilters ? 'Ningún pago coincide' : 'Aún no hay pagos'}
            description="Aparecerán cuando un comprador inicie el pago de un pedido."
          />
        }
        columns={[
          {
            key: 'n',
            header: 'Pedido',
            cell: (p) => (
              <Link
                href={`/payments/${p.intentId}`}
                className="font-medium underline-offset-2 hover:underline"
              >
                #{p.orderNumber}
              </Link>
            ),
          },
          { key: 'm', header: 'Comercio', cell: (p) => p.merchantName },
          { key: 'b', header: 'Comprador', cell: (p) => p.buyerName },
          { key: 'd', header: 'Fecha', cell: (p) => fmt(p.createdAt) },
          {
            key: 'a',
            header: 'Importe',
            className: 'tabular-nums',
            cell: (p) => formatMinor(p.amountMinor),
          },
          {
            key: 'r',
            header: 'Reembolsado',
            className: 'tabular-nums',
            cell: (p) => (BigInt(p.refundedMinor) > 0n ? formatMinor(p.refundedMinor) : '—'),
          },
          {
            key: 'p',
            header: 'Proveedor',
            cell: (p) => (p.provider === 'fake' ? 'Simulado' : 'Mercado Pago'),
          },
          {
            key: 's',
            header: 'Estado',
            cell: (p) => (
              <span className="flex flex-wrap items-center gap-1.5">
                <PaymentStatusBadge status={p.status} />
                {p.hasOpenCase ? <StatusBadge tone="warn">Caso abierto</StatusBadge> : null}
              </span>
            ),
          },
        ]}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/payments', { ...filters, page: p })}
      />
    </>
  );
}
