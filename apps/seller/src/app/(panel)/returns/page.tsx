import type { Metadata } from 'next';
import Link from 'next/link';
import {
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
  EvidenceUploader,
  PageHeader,
  Pagination,
  StatusBadge,
  buttonClasses,
} from '@marketplace/ui';
import { RETURN_EVIDENCE_LIMITS } from '@marketplace/contracts';
import { ReturnActions } from '../../../components/return-actions';
import { buildHref } from '../../../lib/catalog';
import { serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Devoluciones' };

type SearchParams = Promise<{ status?: string; page?: string }>;
const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });
const TONES: Record<ReturnStatus, 'ok' | 'warn' | 'err' | 'info'> = {
  REQUESTED: 'warn',
  APPROVED: 'info',
  RECEIVED: 'info',
  REFUNDED: 'ok',
  CLOSED: 'info',
  REJECTED: 'err',
  CANCELED: 'err',
};

export default async function SellerReturnsPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const result = await (
    await serverApi()
  ).seller.sellerReturns({ page, pageSize: 20, ...(sp.status ? { status: sp.status } : {}) });
  return (
    <>
      <PageHeader
        title="Devoluciones"
        description="Solicitudes de tus compradores sobre pedidos entregados."
        breadcrumb={[{ label: 'Ventas' }, { label: 'Devoluciones' }]}
        actions={
          sp.status ? (
            <Link href="/returns" className={buttonClasses('secondary')}>
              Ver todas
            </Link>
          ) : (
            <Link href="/returns?status=REQUESTED" className={buttonClasses('secondary')}>
              Solo pendientes
            </Link>
          )
        }
      />
      <Alert tone="info" className="mb-4">
        Aprueba o rechaza con un motivo; al aprobar, escribe en la nota cómo debe enviarte el
        producto (dirección y transportista). Revisa las fotos del comprador y, al recibir,
        documenta el estado con tus propias fotos. Cuando recibas el producto, indica cuáles
        artículos vuelven a estar vendibles: solo esos se reponen al inventario. El reembolso al
        comprador lo procesa la plataforma y genera la nota de crédito.
      </Alert>
      <DataTable<ReturnDto>
        caption="Devoluciones de mi comercio"
        rows={result.data}
        rowKey={(r) => r.id}
        empty={
          <EmptyState
            title="Sin devoluciones"
            description="Cuando un comprador la solicite, aparecerá aquí."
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
          { key: 'd', header: 'Fecha', cell: (r) => fmt(r.createdAt) },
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
            key: 'e',
            header: 'Evidencia',
            cell: (r) => (
              <div className="min-w-[260px] space-y-2">
                <EvidenceGallery evidence={r.evidence} base={`/seller/returns/${r.id}/evidence`} />
                {r.status === 'APPROVED' || r.status === 'RECEIVED' ? (
                  <EvidenceUploader
                    path={`/seller/returns/${r.id}/evidence`}
                    app="seller"
                    remaining={
                      RETURN_EVIDENCE_LIMITS.maxPerSide -
                      r.evidence.filter((e) => e.side === 'SELLER').length
                    }
                  />
                ) : null}
              </div>
            ),
          },
          {
            key: 't',
            header: 'Valor',
            className: 'tabular-nums',
            cell: (r) => formatMinor(r.itemsTotalMinor),
          },
          {
            key: 's',
            header: 'Estado',
            cell: (r) => (
              <StatusBadge tone={TONES[r.status]}>{RETURN_STATUS_LABELS[r.status]}</StatusBadge>
            ),
          },
          { key: 'a', header: 'Acción', cell: (r) => <ReturnActions ret={r} /> },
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
