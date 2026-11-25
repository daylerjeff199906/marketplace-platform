import Link from 'next/link';
import type { AdminMerchantRowDto } from '@marketplace/contracts';
import {
  Badge,
  DataTable,
  EmptyState,
  IdentityStatusBadge,
  MerchantStatusBadge,
  VerificationBadge,
} from '@marketplace/ui';

export function MerchantsTable({
  rows,
  empty,
}: {
  rows: AdminMerchantRowDto[];
  empty: React.ReactNode;
}) {
  return (
    <DataTable
      caption="Comercios"
      rows={rows}
      rowKey={(r) => r.id}
      empty={empty ?? <EmptyState title="Sin resultados" />}
      columns={[
        {
          key: 'name',
          header: 'Comercio',
          cell: (r) => (
            <Link
              href={`/merchants/${r.id}`}
              className="font-medium underline-offset-2 hover:underline"
            >
              {r.name}
              <span className="block text-[12px] font-normal text-fog">/{r.slug}</span>
            </Link>
          ),
        },
        {
          key: 'type',
          header: 'Tipo',
          cell: (r) => <Badge>{r.type === 'PLATFORM' ? 'Plataforma' : 'Tercero'}</Badge>,
        },
        { key: 'status', header: 'Estado', cell: (r) => <MerchantStatusBadge status={r.status} /> },
        {
          key: 'verification',
          header: 'Verificación',
          cell: (r) => (
            <span className="flex flex-col items-start gap-1">
              <VerificationBadge level={r.verificationLevel} />
              {r.identityDocStatus === 'PENDING' ? <IdentityStatusBadge status="PENDING" /> : null}
            </span>
          ),
        },
        {
          key: 'owner',
          header: 'Propietario',
          cell: (r) =>
            r.ownerName ? (
              <span>
                {r.ownerName}
                <span className="block text-[12px] text-fog">{r.ownerEmail}</span>
              </span>
            ) : (
              '—'
            ),
        },
        {
          key: 'ruc',
          header: 'RUC',
          cell: (r) => <span className="tabular-nums">{r.rucMasked ?? '—'}</span>,
        },
        {
          key: 'date',
          header: 'Solicitud',
          cell: (r) =>
            r.submittedAt
              ? new Date(r.submittedAt).toLocaleDateString('es-PE')
              : new Date(r.createdAt).toLocaleDateString('es-PE'),
        },
      ]}
    />
  );
}
