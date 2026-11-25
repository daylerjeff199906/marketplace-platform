import type { Metadata } from 'next';
import { FISCAL_DOC_LABELS, PlatformPermission, type IssuerDto } from '@marketplace/contracts';
import { Alert, DataTable, EmptyState, PageHeader, Pagination, StatusBadge } from '@marketplace/ui';
import { IssuerActions } from '../../../../components/fiscal-actions';
import { buildHref, can, requireAdmin, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Emisores' };

type SearchParams = Promise<{ page?: string }>;
const STATUS = {
  PENDING_VERIFICATION: { tone: 'warn', label: 'Pendiente' },
  VERIFIED: { tone: 'ok', label: 'Verificado' },
  REJECTED: { tone: 'err', label: 'Rechazado' },
  SUPERSEDED: { tone: 'info', label: 'Reemplazado' },
} as const;

export default async function IssuersPage({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireAdmin();
  if (!can(me, PlatformPermission.BILLING_READ)) {
    return (
      <Alert tone="warn" title="Sin permiso">
        Tu rol no puede consultar emisores.
      </Alert>
    );
  }
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const result = await (await serverApi()).admin.issuers({ page, pageSize: 20 });
  const canManage = can(me, PlatformPermission.BILLING_MANAGE);
  return (
    <>
      <PageHeader
        title="Emisores"
        description="RUC de cada comercio. Un comprobante solo se emite con el RUC del comercio dueño del pedido."
        breadcrumb={[{ label: 'Tributación' }, { label: 'Emisores' }]}
      />
      <Alert tone="info" className="mb-4">
        Verifica un RUC solo con evidencia (ficha RUC, convenio y autorización del proveedor). El
        formato válido NO implica habilitación ante SUNAT. Al verificar se crean las series propias
        del emisor.
      </Alert>
      <DataTable<IssuerDto>
        caption="Emisores fiscales"
        rows={result.data}
        rowKey={(i) => i.taxProfileId}
        empty={
          <EmptyState
            title="Sin emisores"
            description="Aparecen cuando un comercio registra su perfil tributario."
          />
        }
        columns={[
          { key: 'm', header: 'Comercio', cell: (i) => i.merchantName },
          {
            key: 'r',
            header: 'RUC',
            cell: (i) => (
              <span className="block">
                {i.ruc}
                <span className="block text-[13px] text-fog">{i.legalName}</span>
              </span>
            ),
          },
          {
            key: 's',
            header: 'Estado',
            cell: (i) => (
              <StatusBadge tone={STATUS[i.status].tone}>{STATUS[i.status].label}</StatusBadge>
            ),
          },
          {
            key: 'c',
            header: 'Conexión',
            cell: (i) =>
              i.connection
                ? `${i.connection.provider === 'fake' ? 'Simulada' : i.connection.provider}`
                : '—',
          },
          {
            key: 'e',
            header: 'Series',
            cell: (i) =>
              i.series.length
                ? i.series
                    .map(
                      (s) =>
                        `${s.series} (${FISCAL_DOC_LABELS[s.documentType]} · sig. ${s.nextCorrelative})`,
                    )
                    .join(', ')
                : '—',
          },
          {
            key: 'a',
            header: 'Acción',
            cell: (i) =>
              canManage ? <IssuerActions taxProfileId={i.taxProfileId} status={i.status} /> : null,
          },
        ]}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/billing/issuers', { page: p })}
      />
    </>
  );
}
