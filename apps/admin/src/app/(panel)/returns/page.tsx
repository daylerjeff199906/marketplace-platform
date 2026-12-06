import type { Metadata } from 'next';
import Link from 'next/link';
import {
  PlatformPermission,
  RETURN_STATUS_LABELS,
  formatMinor,
  type ReturnDto,
  type ReturnStatus,
} from '@marketplace/contracts';
import {
  Alert,
  DataTable,
  EmptyState,
  EvidenceGallery,
  PageHeader,
  Pagination,
  StatusBadge,
} from '@marketplace/ui';
import { ReturnDecision } from '../../../components/fiscal-actions';
import { buildHref, can, requireAdmin, serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Devoluciones' };

type SearchParams = Promise<{ status?: string; page?: string }>;
const selectClasses = 'block rounded-input border border-mist bg-snow px-3.5 py-2.5';
const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
const TONES: Record<ReturnStatus, 'ok' | 'warn' | 'err' | 'info'> = {
  REQUESTED: 'warn',
  APPROVED: 'info',
  RECEIVED: 'warn',
  REFUNDED: 'ok',
  CLOSED: 'info',
  REJECTED: 'err',
  CANCELED: 'err',
};

export default async function AdminReturnsPage({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireAdmin();
  if (!can(me, PlatformPermission.RETURNS_READ)) {
    return (
      <Alert tone="warn" title="Sin permiso">
        Tu rol no puede consultar devoluciones.
      </Alert>
    );
  }
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const result = await (
    await serverApi()
  ).admin.returns({ page, pageSize: 20, ...(sp.status ? { status: sp.status } : {}) });
  const canDecide = can(me, PlatformPermission.RETURNS_MANAGE);
  const canRefund = can(me, PlatformPermission.PAYMENTS_REFUND);
  return (
    <>
      <PageHeader
        title="Devoluciones"
        description="Cola de devoluciones. El vendedor aprueba y recibe; el reembolso se gestiona aquí cuando el producto fue recibido."
        breadcrumb={[{ label: 'Operaciones' }, { label: 'Devoluciones' }]}
      />
      <Alert tone="info" className="mb-4">
        Una devolución no cambia el pedido ni el comprobante original: el reembolso genera una nota
        de crédito y la reposición de stock solo ocurre cuando el vendedor confirma que el producto
        es vendible.
      </Alert>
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
            {Object.entries(RETURN_STATUS_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <button
          type="submit"
          className="min-h-11 rounded-button bg-lime px-4 font-semibold text-obsidian hover:bg-lime-hover"
        >
          Filtrar
        </button>
      </form>
      <DataTable<ReturnDto>
        caption="Devoluciones"
        rows={result.data}
        rowKey={(r) => r.id}
        empty={
          <EmptyState
            title="Sin devoluciones"
            description="Aparecerán cuando un comprador las solicite."
          />
        }
        columns={[
          { key: 'n', header: 'N.º', cell: (r) => `#${r.number}` },
          {
            key: 'o',
            header: 'Pedido',
            cell: (r) => (
              <Link href={`/orders/${r.sellerOrderId}`} className="underline underline-offset-2">
                #{r.orderNumber}
              </Link>
            ),
          },
          { key: 'm', header: 'Comercio', cell: (r) => r.merchantName },
          {
            key: 'i',
            header: 'Artículos',
            cell: (r) => (
              <span className="block text-[13px]">
                {r.items.map((i) => `${i.quantity} × ${i.productName}`).join(', ')}
                <span className="block text-fog">{r.reason}</span>
              </span>
            ),
          },
          {
            key: 'v',
            header: 'Valor',
            className: 'tabular-nums',
            cell: (r) => formatMinor(r.itemsTotalMinor),
          },
          {
            key: 'ev',
            header: 'Evidencia',
            cell: (r) => (
              <div className="min-w-[240px]">
                <EvidenceGallery evidence={r.evidence} base={`/admin/returns/${r.id}/evidence`} />
              </div>
            ),
          },
          { key: 'd', header: 'Fecha', cell: (r) => fmt(r.createdAt) },
          {
            key: 's',
            header: 'Estado',
            cell: (r) => (
              <StatusBadge tone={TONES[r.status]}>{RETURN_STATUS_LABELS[r.status]}</StatusBadge>
            ),
          },
          {
            key: 'a',
            header: 'Acción',
            cell: (r) =>
              r.status === 'REQUESTED' && canDecide ? (
                <ReturnDecision returnId={r.id} />
              ) : r.status === 'RECEIVED' && canRefund && r.paymentIntentId ? (
                <Link
                  href={`/payments/${r.paymentIntentId}?returnId=${r.id}`}
                  className="underline underline-offset-2"
                >
                  Reembolsar
                </Link>
              ) : null,
          },
        ]}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/returns', { status: sp.status, page: p })}
      />
    </>
  );
}
