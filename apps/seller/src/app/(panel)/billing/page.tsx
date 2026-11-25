import type { Metadata } from 'next';
import Link from 'next/link';
import {
  FISCAL_DOC_LABELS,
  INVOICE_STATUS_LABELS,
  formatMinor,
  type InvoiceDto,
  type InvoiceStatus,
} from '@marketplace/contracts';
import { Alert, DataTable, EmptyState, PageHeader, Pagination, StatusBadge } from '@marketplace/ui';
import { buildHref } from '../../../lib/catalog';
import { serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Facturación' };

type SearchParams = Promise<{ page?: string }>;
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

export default async function BillingPage({ searchParams }: { searchParams: SearchParams }) {
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const api = await serverApi();
  const [result, issuer] = await Promise.all([
    api.seller.invoices({ page, pageSize: 20 }),
    api.seller.issuer(),
  ]);
  const verified = issuer.issuers.some((i) => i.status === 'VERIFIED');
  return (
    <>
      <PageHeader
        title="Facturación"
        description="Comprobantes de tus ventas, emitidos con TU RUC. Se generan al confirmarse el pago."
        breadcrumb={[{ label: 'Ventas' }, { label: 'Facturación' }]}
      />
      {!verified ? (
        <Alert tone="warn" title="Tu emisor aún no está verificado" className="mb-4">
          Mientras la plataforma no verifique tu RUC, los comprobantes de tus ventas quedan en
          espera (no se emiten con el RUC de otra persona). Revisa el estado en{' '}
          <Link href="/settings/tax" className="underline underline-offset-2">
            Datos fiscales
          </Link>
          .
        </Alert>
      ) : null}
      {issuer.provider.simulated ? (
        <Alert tone="info" title="Modo prueba" className="mb-4">
          {issuer.provider.note}
        </Alert>
      ) : null}
      <DataTable<InvoiceDto>
        caption="Comprobantes de mi comercio"
        rows={result.data}
        rowKey={(i) => i.id}
        empty={
          <EmptyState
            title="Aún no hay comprobantes"
            description="Aparecerán cuando se pague un pedido tuyo."
          />
        }
        columns={[
          {
            key: 'num',
            header: 'Comprobante',
            cell: (i) => (
              <span>
                <span className="block font-medium">{i.number ?? 'Sin numerar'}</span>
                <span className="block text-[13px] text-fog">{FISCAL_DOC_LABELS[i.type]}</span>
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
            key: 'r',
            header: 'Receptor',
            cell: (i) => (
              <span className="block text-[13px]">
                {i.recipient.name}
                <span className="block text-fog">
                  {i.recipient.docType === 'NONE'
                    ? 'Sin documento'
                    : `${i.recipient.docType} ${i.recipient.docNumber}`}
                </span>
              </span>
            ),
          },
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
              <StatusBadge tone={TONES[i.status]}>{INVOICE_STATUS_LABELS[i.status]}</StatusBadge>
            ),
          },
          {
            key: 'f',
            header: 'Archivos',
            cell: (i) =>
              i.assets.length === 0 ? (
                <span className="text-[13px] text-fog">—</span>
              ) : (
                <span className="flex gap-3 text-[13px]">
                  {i.assets.map((a) => (
                    <a
                      key={a.kind}
                      className="underline underline-offset-2"
                      href={`/api/v1/seller/billing/invoices/${i.id}/assets/${a.kind.toLowerCase()}`}
                    >
                      {a.kind}
                      {a.simulated ? ' (simulado)' : ''}
                    </a>
                  ))}
                </span>
              ),
          },
        ]}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/billing', { page: p })}
      />
    </>
  );
}
