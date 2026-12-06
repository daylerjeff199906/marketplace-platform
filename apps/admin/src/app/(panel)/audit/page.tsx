import type { Metadata } from 'next';
import { ApiError } from '@marketplace/api-client';
import {
  Alert,
  EmptyState,
  PageHeader,
  Pagination,
  DataTable,
  FilterBar,
  FilterInput,
} from '@marketplace/ui';
import { buildHref, requireAdmin, serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Auditoría' };

type SearchParams = Promise<{ action?: string; resourceType?: string; page?: string }>;

export default async function AuditPage({ searchParams }: { searchParams: SearchParams }) {
  await requireAdmin();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const filters = { action: sp.action, resourceType: sp.resourceType };

  let result;
  try {
    result = await (await serverApi()).admin.audit({ ...filters, page, pageSize: 25 });
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) {
      return (
        <>
          <PageHeader title="Auditoría" />
          <Alert tone="warn" title="Sin permiso">
            Tu rol no puede consultar el registro de auditoría.
          </Alert>
        </>
      );
    }
    throw e;
  }

  return (
    <>
      <PageHeader
        title="Auditoría"
        description="Registro inmutable de acciones sensibles. No se puede editar ni borrar."
      />
      <FilterBar clearHref={sp.action || sp.resourceType ? '/audit' : undefined}>
        <FilterInput
          name="action"
          label="Acción (prefijo)"
          placeholder="Acción, ej. merchant."
          defaultValue={sp.action}
          className="w-44"
        />
        <FilterInput
          name="resourceType"
          label="Tipo de recurso"
          placeholder="Recurso, ej. Merchant"
          defaultValue={sp.resourceType}
          className="w-44"
        />
      </FilterBar>
      <DataTable
        caption="Registro de auditoría"
        rows={result.data}
        rowKey={(r) => r.id}
        empty={
          <EmptyState
            title="Sin eventos de auditoría"
            description="Las acciones sensibles se registrarán aquí."
          />
        }
        columns={[
          {
            key: 'date',
            header: 'Fecha',
            cell: (r) => (
              <span className="tabular-nums">{new Date(r.createdAt).toLocaleString('es-PE')}</span>
            ),
          },
          { key: 'actor', header: 'Actor', cell: (r) => r.actorName ?? 'Sistema' },
          {
            key: 'action',
            header: 'Acción',
            cell: (r) => <code className="text-[13px]">{r.action}</code>,
          },
          {
            key: 'resource',
            header: 'Recurso',
            cell: (r) => (
              <span>
                {r.resourceType}
                <span className="block text-[12px] text-fog">{r.resourceId.slice(0, 8)}…</span>
              </span>
            ),
          },
          {
            key: 'req',
            header: 'Request',
            cell: (r) => (
              <span className="text-[12px] text-fog">{r.requestId?.slice(0, 8) ?? '—'}</span>
            ),
          },
        ]}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/audit', { ...filters, page: p })}
      />
    </>
  );
}
