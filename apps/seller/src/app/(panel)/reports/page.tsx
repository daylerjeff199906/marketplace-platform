import type { Metadata } from 'next';
import { PageHeader } from '@marketplace/ui';
import { ReportsPanel } from '../../../components/reports-panel';
import { requireMerchant } from '../../../lib/api';

export const metadata: Metadata = { title: 'Reportes' };

export default async function ReportsPage() {
  const { merchant } = await requireMerchant();
  return (
    <>
      <PageHeader
        title="Reportes"
        description="Descarga tus ventas, comisiones y devoluciones en CSV para abrirlos en Excel."
        breadcrumb={[{ label: 'Ventas' }, { label: 'Reportes' }]}
      />
      <ReportsPanel permissions={merchant.myPermissions} />
    </>
  );
}
