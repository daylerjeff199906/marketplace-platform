import type { Metadata } from 'next';
import Link from 'next/link';
import {
  FISCAL_DOC_LABELS,
  INVOICE_STATUS_LABELS,
  PlatformPermission,
  formatMinor,
  type AdminInvoiceDto,
  type InvoiceStatus,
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
import { RetryInvoiceButton } from '../../../../components/fiscal-actions';
import { buildHref, can, requireAdmin, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Comprobantes' };

type SearchParams = Promise<{ status?: string; type?: string; q?: string; page?: string }>;
const selectClasses = 'block rounded-input border border-mist bg-snow px-3.5 py-2.5';
const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
const TONES: Record<InvoiceStatus, 'ok' | 'warn' | 'err' | 'info'> = {
  ON_HOLD: 'warn',
  PENDING: 'warn',
  ISSUING: 'warn',
  SIMULATED: 'info',
  ACCEPTED: 'ok',
  OBSERVED: 'warn',
  REJECTED: 'err',
};

export default async function InvoicesPage({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireAdmin();
  if (!can(me, PlatformPermission.BILLING_READ)) {
    return (
      <Alert tone="warn" title="Sin permiso">
        Tu rol no puede consultar comprobantes.
      </Alert>
    );
  }
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const filters = { status: sp.status, type: sp.type, q: sp.q };
  const hasFilters = Boolean(sp.status || sp.type || sp.q);
  const api = await serverApi();
  const [result, provider] = await Promise.all([
    api.admin.invoices({ ...filters, page, pageSize: 20 }),
    api.admin.fiscalProvider(),
  ]);
  const canManage = can(me, PlatformPermission.BILLING_MANAGE);

  return (
    <>
      <PageHeader
        title="Comprobantes"
        description="Cola de emisión y estado de cada comprobante. Un rechazo fiscal no deshace el pago ni el pedido."
        breadcrumb={[{ label: 'Tributación' }, { label: 'Comprobantes' }]}
      />
      <Alert
        tone={provider.simulated ? 'warn' : 'info'}
        title={provider.simulated ? 'Proveedor simulado' : 'Proveedor fiscal'}
        className="mb-4"
      >
        {provider.note}
      </Alert>
      <form
        method="get"
        role="search"
        className="mb-4 flex flex-wrap items-end gap-3 rounded-panel border border-cloud bg-snow p-4"
      >
        <div className="min-w-[200px] flex-1">
          <label htmlFor="q" className="mb-1 block text-sm font-medium">
            Buscar
          </label>
          <input
            id="q"
            name="q"
            defaultValue={sp.q ?? ''}
            placeholder="N.º de pedido, receptor o RUC"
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
            {Object.entries(INVOICE_STATUS_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="type" className="mb-1 block text-sm font-medium">
            Tipo
          </label>
          <select id="type" name="type" defaultValue={sp.type ?? ''} className={selectClasses}>
            <option value="">Todos</option>
            {Object.entries(FISCAL_DOC_LABELS).map(([k, l]) => (
              <option key={k} value={k}>
                {l}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={buttonClasses('primary')}>
          Filtrar
        </button>
        {hasFilters ? (
          <Link href="/billing/invoices" className={buttonClasses('ghost')}>
            Limpiar
          </Link>
        ) : null}
      </form>
      <DataTable<AdminInvoiceDto>
        caption="Comprobantes"
        rows={result.data}
        rowKey={(i) => i.id}
        empty={
          <EmptyState
            title={hasFilters ? 'Ningún comprobante coincide' : 'Aún no hay comprobantes'}
            description="Se crean cuando se confirma el pago de un pedido."
          />
        }
        columns={[
          {
            key: 'n',
            header: 'Comprobante',
            cell: (i) => (
              <span>
                <span className="block font-medium">{i.number ?? 'Sin numerar'}</span>
                <span className="block text-[13px] text-fog">
                  {FISCAL_DOC_LABELS[i.type]}
                  {i.relatedNumber ? ` de ${i.relatedNumber}` : ''}
                </span>
              </span>
            ),
          },
          {
            key: 'o',
            header: 'Pedido',
            cell: (i) => (
              <Link href={`/orders/${i.sellerOrderId}`} className="underline underline-offset-2">
                #{i.orderNumber}
              </Link>
            ),
          },
          {
            key: 'e',
            header: 'Emisor',
            cell: (i) => (
              <span className="block text-[13px]">
                {i.merchantName}
                <span className="block text-fog">
                  {i.issuer ? `RUC ${i.issuer.ruc}` : 'Sin emisor verificado'}
                </span>
              </span>
            ),
          },
          { key: 'r', header: 'Receptor', cell: (i) => i.recipient.name },
          { key: 'd', header: 'Fecha', cell: (i) => fmt(i.createdAt) },
          {
            key: 't',
            header: 'Total',
            className: 'tabular-nums',
            cell: (i) => formatMinor(i.totalMinor),
          },
          {
            key: 's',
            header: 'Estado',
            cell: (i) => (
              <span className="block">
                <StatusBadge tone={TONES[i.status]}>{INVOICE_STATUS_LABELS[i.status]}</StatusBadge>
                {i.lastError ? (
                  <span className="mt-1 block max-w-[240px] text-[12px] text-err-fg">
                    {i.lastError} ({i.attempts} intentos)
                  </span>
                ) : null}
              </span>
            ),
          },
          {
            key: 'a',
            header: 'Acción',
            cell: (i) =>
              canManage &&
              (i.status === 'REJECTED' ||
                ((i.status === 'ISSUING' || i.status === 'PENDING') && i.lastError)) ? (
                <RetryInvoiceButton invoiceId={i.id} />
              ) : i.assets.length > 0 ? (
                <a
                  className="text-[13px] underline underline-offset-2"
                  href={`/api/v1/admin/billing/invoices/${i.id}/assets/${i.assets[0]!.kind.toLowerCase()}`}
                >
                  Descargar {i.assets[0]!.kind}
                </a>
              ) : null,
          },
        ]}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/billing/invoices', { ...filters, page: p })}
      />
    </>
  );
}
