import type { Metadata } from 'next';
import {
  PlatformPermission,
  formatMinor,
  type CategoryNodeDto,
  type CommissionDto,
} from '@marketplace/contracts';
import {
  Alert,
  CommissionStatusBadge,
  DataTable,
  EmptyState,
  PageHeader,
  Pagination,
} from '@marketplace/ui';
import { CommissionManager } from '../../../components/commission-manager';
import { buildHref, can, requireAdmin, serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Comisiones' };

type SearchParams = Promise<{ page?: string }>;
const pct = (bps: number) => `${(bps / 100).toFixed(2).replace('.', ',')} %`;

function flatten(nodes: CategoryNodeDto[], out: { id: string; name: string }[] = []) {
  for (const n of nodes) {
    out.push({ id: n.id, name: n.name });
    if (n.children?.length) flatten(n.children, out);
  }
  return out;
}

export default async function AdminCommissionsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const me = await requireAdmin();
  if (!can(me, PlatformPermission.COMMISSIONS_READ)) {
    return (
      <Alert tone="warn" title="Sin permiso">
        Tu rol no puede consultar comisiones.
      </Alert>
    );
  }
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const api = await serverApi();
  const [rules, generated, merchants, categories] = await Promise.all([
    api.admin.commissionRules(),
    api.admin.commissions({ page, pageSize: 15 }),
    api.admin.merchants({ status: 'APPROVED', pageSize: 100 }),
    api.admin.categories(),
  ]);

  return (
    <>
      <PageHeader
        title="Comisiones"
        description="Reglas versionadas de la plataforma y comisiones ya calculadas por pedido."
        breadcrumb={[{ label: 'Finanzas' }, { label: 'Comisiones' }]}
      />
      <CommissionManager
        rules={rules}
        merchants={merchants.data.map((m) => ({ id: m.id, name: m.name }))}
        categories={flatten(categories)}
        canManage={can(me, PlatformPermission.COMMISSIONS_MANAGE)}
      />
      <section aria-labelledby="generadas" className="mt-8">
        <h2 id="generadas" className="mb-3 text-lg font-semibold">
          Comisiones generadas
        </h2>
        <DataTable<CommissionDto>
          caption="Comisiones calculadas"
          rows={generated.data}
          rowKey={(c) => c.id}
          empty={
            <EmptyState
              title="Aún no hay comisiones"
              description="Se calculan cuando un comprador inicia el pago de un pedido."
            />
          }
          columns={[
            { key: 'o', header: 'Pedido', cell: (c) => `#${c.orderNumber}` },
            { key: 'm', header: 'Comercio', cell: (c) => c.merchantName },
            {
              key: 'b',
              header: 'Base',
              className: 'tabular-nums',
              cell: (c) => formatMinor(c.baseMinor),
            },
            { key: 'r', header: 'Tasa', className: 'tabular-nums', cell: (c) => pct(c.rateBps) },
            {
              key: 'f',
              header: 'Comisión',
              className: 'tabular-nums',
              cell: (c) => formatMinor(c.feeMinor),
            },
            {
              key: 'v',
              header: 'Revertida',
              className: 'tabular-nums',
              cell: (c) => (BigInt(c.reversedMinor) > 0n ? formatMinor(c.reversedMinor) : '—'),
            },
            {
              key: 's',
              header: 'Estado',
              cell: (c) => <CommissionStatusBadge status={c.status} />,
            },
          ]}
        />
        <Pagination
          page={generated.meta.page}
          totalPages={generated.meta.totalPages}
          total={generated.meta.total}
          hrefFor={(p) => buildHref('/commissions', { page: p })}
        />
      </section>
    </>
  );
}
