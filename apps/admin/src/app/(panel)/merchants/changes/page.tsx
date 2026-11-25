import type { Metadata } from 'next';
import Link from 'next/link';
import {
  MERCHANT_CHANGE_KIND_LABELS,
  MERCHANT_CHANGE_STATUS_LABELS,
  PlatformPermission,
  type MerchantChangeDto,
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
import { MerchantChangeDecision } from '../../../../components/merchant-change-decision';
import { buildHref, can, requireAdmin, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Cambios de RUC y titular' };

type SearchParams = Promise<{ status?: string; kind?: string; page?: string }>;
const selectClasses = 'block rounded-input border border-mist bg-snow px-3.5 py-2.5';
const TONE = { PENDING: 'warn', APPROVED: 'ok', REJECTED: 'err', CANCELED: 'info' } as const;
const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

export default async function MerchantChangesPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireAdmin();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const filters = { status: sp.status ?? 'PENDING', kind: sp.kind };
  const result = await (
    await serverApi()
  ).admin.merchantChanges({
    page,
    pageSize: 20,
    ...(filters.status && filters.status !== 'ALL' ? { status: filters.status } : {}),
    ...(filters.kind ? { kind: filters.kind } : {}),
  });
  const canDecide = can(me, PlatformPermission.MERCHANTS_REVIEW);
  return (
    <>
      <PageHeader
        title="Cambios de RUC y titular"
        description="Trámites sensibles de comercios ya aprobados. Nada se aplica hasta que lo apruebas; lo decidido queda inmutable y auditado."
        breadcrumb={[{ label: 'Comercios', href: '/merchants' }, { label: 'Cambios' }]}
      />
      {!canDecide ? (
        <Alert tone="info" className="mb-4">
          Tu rol puede consultar estas solicitudes, pero no decidirlas.
        </Alert>
      ) : null}
      <form
        method="get"
        role="search"
        className="mb-4 flex flex-wrap items-end gap-3 rounded-panel border border-cloud bg-snow p-4"
      >
        <div>
          <label htmlFor="status" className="mb-1 block text-sm font-medium">
            Estado
          </label>
          <select id="status" name="status" defaultValue={filters.status} className={selectClasses}>
            <option value="ALL">Todos</option>
            {Object.entries(MERCHANT_CHANGE_STATUS_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="kind" className="mb-1 block text-sm font-medium">
            Tipo
          </label>
          <select id="kind" name="kind" defaultValue={sp.kind ?? ''} className={selectClasses}>
            <option value="">Todos</option>
            {Object.entries(MERCHANT_CHANGE_KIND_LABELS).map(([k, label]) => (
              <option key={k} value={k}>
                {label}
              </option>
            ))}
          </select>
        </div>
        <button type="submit" className={buttonClasses('primary')}>
          Filtrar
        </button>
        <Link href="/merchants/changes" className={buttonClasses('ghost')}>
          Pendientes
        </Link>
      </form>
      <DataTable<MerchantChangeDto>
        caption="Solicitudes de cambio"
        rows={result.data}
        rowKey={(c) => c.id}
        empty={
          <EmptyState
            title="Sin solicitudes"
            description="Cuando un titular pida un cambio de RUC o de titular, aparecerá aquí."
          />
        }
        columns={[
          {
            key: 'm',
            header: 'Comercio',
            cell: (c) => (
              <Link
                href={`/merchants/${c.merchant.id}`}
                className="font-medium underline-offset-2 hover:underline"
              >
                {c.merchant.name}
                <span className="block text-[12px] font-normal text-fog">
                  Pedido por {c.requestedByName} · {fmt(c.createdAt)}
                </span>
              </Link>
            ),
          },
          {
            key: 'k',
            header: 'Qué pide',
            cell: (c) => (
              <span className="block max-w-[320px] text-[14px]">
                <strong>{MERCHANT_CHANGE_KIND_LABELS[c.kind]}</strong>
                {c.tax ? (
                  <span className="block">
                    {c.tax.currentRucMasked ?? '—'} → {c.tax.ruc ?? c.tax.rucMasked}
                    <span className="block text-steel">{c.tax.legalName}</span>
                    <span className="block text-steel">{c.tax.fiscalAddress}</span>
                  </span>
                ) : null}
                {c.newOwner ? (
                  <span className="block">
                    Nuevo titular: {c.newOwner.name}
                    <span className="block text-steel">{c.newOwner.email}</span>
                  </span>
                ) : null}
              </span>
            ),
          },
          {
            key: 'r',
            header: 'Motivo y respaldo',
            cell: (c) => (
              <span className="block max-w-[300px] text-[13px]">
                {c.reason}
                {c.documents.length > 0 ? (
                  <span className="mt-1 block text-fog">
                    Documentos: {c.documents.map((d) => d.kindLabel).join(', ')} ·{' '}
                    <Link
                      href={`/merchants/${c.merchant.id}?tab=documentos`}
                      className="underline underline-offset-2"
                    >
                      revisar
                    </Link>
                  </span>
                ) : (
                  <span className="mt-1 block text-fog">Sin documentos adjuntos</span>
                )}
                {c.decisionNote ? <span className="mt-1 block">Nota: {c.decisionNote}</span> : null}
              </span>
            ),
          },
          {
            key: 's',
            header: 'Estado',
            cell: (c) => (
              <span className="block">
                <StatusBadge tone={TONE[c.status]}>
                  {MERCHANT_CHANGE_STATUS_LABELS[c.status]}
                </StatusBadge>
                {c.decidedAt ? (
                  <span className="mt-1 block text-[12px] text-fog">{fmt(c.decidedAt)}</span>
                ) : null}
              </span>
            ),
          },
          {
            key: 'a',
            header: 'Acción',
            cell: (c) =>
              canDecide ? (
                <MerchantChangeDecision change={c} />
              ) : (
                <span className="text-[13px] text-fog">—</span>
              ),
          },
        ]}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/merchants/changes', { ...filters, page: p })}
      />
    </>
  );
}
