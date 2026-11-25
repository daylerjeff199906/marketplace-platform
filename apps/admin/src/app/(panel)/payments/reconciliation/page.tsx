import type { Metadata } from 'next';
import Link from 'next/link';
import {
  PlatformPermission,
  RECONCILIATION_TYPE_LABELS,
  formatMinor,
  type ReconciliationCaseDto,
} from '@marketplace/contracts';
import {
  Alert,
  DataTable,
  EmptyState,
  PageHeader,
  Pagination,
  StatusBadge,
  buttonClasses,
} from '@marketplace/ui';
import { ResolveCaseButton } from '../../../../components/resolve-case';
import { buildHref, can, requireAdmin, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Conciliación' };

type SearchParams = Promise<{ status?: string; page?: string }>;
const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

export default async function ReconciliationPage({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireAdmin();
  const sp = await searchParams;
  const status = sp.status === 'RESOLVED' ? 'RESOLVED' : 'OPEN';
  const page = Math.max(1, Number(sp.page) || 1);
  const result = await (
    await serverApi()
  ).admin.reconciliationCases({ status, page, pageSize: 20 });
  const canResolve = can(me, PlatformPermission.PAYMENTS_REFUND);

  return (
    <>
      <PageHeader
        title="Conciliación"
        description="Pagos que no cuadran con lo esperado. Nada se aprueba ni se vende automáticamente: cada caso lo resuelve una persona."
        breadcrumb={[{ label: 'Finanzas' }, { label: 'Conciliación' }]}
        actions={
          <Link
            href={buildHref('/payments/reconciliation', {
              status: status === 'OPEN' ? 'RESOLVED' : 'OPEN',
            })}
            className={buttonClasses('secondary')}
          >
            {status === 'OPEN' ? 'Ver resueltos' : 'Ver abiertos'}
          </Link>
        }
      />
      <Alert tone="info" className="mb-4">
        Tipos: pago aprobado tras vencer la reserva (no se vende ni descuenta stock; se reembolsa o
        se resuelve), importe o moneda distintos, cuenta del proveedor distinta a la del comercio y
        cobros sin pedido asociado.
      </Alert>
      <DataTable<ReconciliationCaseDto>
        caption={status === 'OPEN' ? 'Casos abiertos' : 'Casos resueltos'}
        rows={result.data}
        rowKey={(c) => c.id}
        empty={
          <EmptyState
            title={status === 'OPEN' ? 'Sin casos abiertos' : 'Sin casos resueltos'}
            description="Los casos aparecen cuando un pago no coincide con lo esperado."
          />
        }
        columns={[
          { key: 't', header: 'Tipo', cell: (c) => RECONCILIATION_TYPE_LABELS[c.type] },
          {
            key: 'o',
            header: 'Pedido',
            cell: (c) =>
              c.intentId ? (
                <Link href={`/payments/${c.intentId}`} className="underline underline-offset-2">
                  {c.orderNumber ? `#${c.orderNumber}` : 'Ver pago'}
                </Link>
              ) : (
                '—'
              ),
          },
          { key: 'm', header: 'Comercio', cell: (c) => c.merchantName ?? '—' },
          {
            key: 'a',
            header: 'Importe',
            className: 'tabular-nums',
            cell: (c) => (c.amountMinor ? formatMinor(c.amountMinor) : '—'),
          },
          { key: 'd', header: 'Fecha', cell: (c) => fmt(c.createdAt) },
          {
            key: 's',
            header: 'Estado',
            cell: (c) =>
              c.status === 'OPEN' ? (
                <StatusBadge tone="warn">Abierto</StatusBadge>
              ) : (
                <span className="text-[13px] text-steel">{c.resolution}</span>
              ),
          },
          {
            key: 'x',
            header: 'Acción',
            cell: (c) =>
              c.status === 'OPEN' && canResolve ? <ResolveCaseButton caseId={c.id} /> : null,
          },
        ]}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/payments/reconciliation', { status, page: p })}
      />
    </>
  );
}
