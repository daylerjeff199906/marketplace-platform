import type { Metadata } from 'next';
import Link from 'next/link';
import { RETURN_STATUS_LABELS, formatMinor } from '@marketplace/contracts';
import {
  Alert,
  Card,
  EmptyState,
  EvidenceGallery,
  EvidenceUploader,
  RemovableEvidence,
  StatusBadge,
} from '@marketplace/ui';
import { RETURN_EVIDENCE_LIMITS } from '@marketplace/contracts';
import { CancelReturnButton } from '../../../components/return-request';
import { fmtDate } from '../../../components/order-parts';
import { requireBuyer, serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Mis devoluciones', robots: { index: false } };

const TONES = {
  REQUESTED: 'warn',
  APPROVED: 'info',
  RECEIVED: 'info',
  REFUNDED: 'ok',
  CLOSED: 'info',
  REJECTED: 'err',
  CANCELED: 'err',
} as const;

export default async function ReturnsPage() {
  await requireBuyer('/cuenta/devoluciones');
  const result = await (await serverApi()).buyer.returns({ pageSize: 50 });
  return (
    <div className="mx-auto max-w-[900px] px-4 py-10 sm:px-6">
      <p className="mb-2 text-[13px] text-fog">
        <Link href="/cuenta" className="hover:underline">
          Mi cuenta
        </Link>{' '}
        / Devoluciones
      </p>
      <h1 className="text-[32px] font-semibold leading-tight">Mis devoluciones</h1>
      <Alert tone="info" className="mt-4">
        Puedes pedir una devolución desde el detalle de un pedido entregado. El reembolso se procesa
        después de que el vendedor reciba el producto.
      </Alert>
      {result.data.length === 0 ? (
        <div className="mt-6">
          <EmptyState
            title="Aún no tienes devoluciones"
            description="Cuando solicites una, aparecerá aquí."
          />
        </div>
      ) : (
        <ul className="mt-6 space-y-4">
          {result.data.map((r) => (
            <li key={r.id}>
              <Card radius="editorial">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <p className="text-[13px] text-fog">
                      Devolución #{r.number} ·{' '}
                      <Link
                        href={`/cuenta/pedidos/${r.sellerOrderId}`}
                        className="underline underline-offset-2"
                      >
                        Pedido #{r.orderNumber}
                      </Link>{' '}
                      · {fmtDate(r.createdAt)}
                    </p>
                    <h2 className="text-lg font-semibold">{r.merchantName}</h2>
                  </div>
                  <StatusBadge tone={TONES[r.status]}>{RETURN_STATUS_LABELS[r.status]}</StatusBadge>
                </div>
                <ul className="mt-3 text-[14px]">
                  {r.items.map((i) => (
                    <li key={i.orderItemId}>
                      {i.quantity} × {i.productName}
                    </li>
                  ))}
                </ul>
                <p className="mt-2 text-[14px] text-steel">Motivo: {r.reason}</p>
                {r.decisionNote ? (
                  <p className="text-[14px] text-steel">
                    {r.status === 'APPROVED' ? 'Cómo enviarlo: ' : 'Respuesta: '}
                    {r.decisionNote}
                  </p>
                ) : null}
                <div className="mt-3">
                  <p className="mb-2 text-[13px] font-medium">Archivos adjuntos</p>
                  {r.status === 'REQUESTED' ? (
                    <RemovableEvidence
                      evidence={r.evidence}
                      base={`/returns/${r.id}/evidence`}
                      app="storefront"
                    />
                  ) : (
                    <EvidenceGallery evidence={r.evidence} base={`/returns/${r.id}/evidence`} />
                  )}
                  {r.status === 'REQUESTED' || r.status === 'APPROVED' ? (
                    <div className="mt-3">
                      <EvidenceUploader
                        path={`/returns/${r.id}/evidence`}
                        app="storefront"
                        remaining={
                          RETURN_EVIDENCE_LIMITS.maxPerSide -
                          r.evidence.filter((e) => e.side === 'BUYER').length
                        }
                      />
                    </div>
                  ) : null}
                </div>
                {r.status === 'REFUNDED' ? (
                  <p className="mt-2 text-[14px]">Reembolsado: {formatMinor(r.refundedMinor)}</p>
                ) : null}
                {r.status === 'REQUESTED' || r.status === 'APPROVED' ? (
                  <div className="mt-3 flex justify-end">
                    <CancelReturnButton returnId={r.id} />
                  </div>
                ) : null}
              </Card>
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
