import type { Metadata } from 'next';
import { EmptyState, PageHeader, Pagination } from '@marketplace/ui';
import { MerchantsTable } from '../../../../components/merchants-table';
import { buildHref, requireAdmin, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Solicitudes' };

export default async function ApplicationsPage({
  searchParams,
}: {
  searchParams: Promise<{ page?: string }>;
}) {
  await requireAdmin();
  const page = Math.max(1, Number((await searchParams).page) || 1);
  const result = await (await serverApi()).admin.applications({ page, pageSize: 20 });
  return (
    <>
      <PageHeader
        title="Solicitudes de comercios"
        description="Cola de revisión: las más antiguas primero. Incluye solicitudes en revisión y con observaciones pendientes."
        breadcrumb={[{ label: 'Comercios', href: '/merchants' }, { label: 'Solicitudes' }]}
      />
      <MerchantsTable
        rows={result.data}
        empty={
          <EmptyState
            title="No hay solicitudes pendientes"
            description="Cuando un vendedor envíe su solicitud, aparecerá en esta cola."
          />
        }
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/merchants/applications', { page: p })}
      />
    </>
  );
}
