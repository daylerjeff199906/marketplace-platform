import type { Metadata } from 'next';
import { PlatformPermission } from '@marketplace/contracts';
import { PageHeader } from '@marketplace/ui';
import { BrandManager } from '../../../../components/taxonomy-manager';
import { can, requireAdmin, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Marcas' };

export default async function BrandsPage() {
  const me = await requireAdmin();
  const brands = await (await serverApi()).admin.brands();
  return (
    <>
      <PageHeader
        title="Marcas"
        description="Catálogo de marcas. No se pueden eliminar marcas con productos asociados."
        breadcrumb={[{ label: 'Catálogo' }, { label: 'Marcas' }]}
      />
      <BrandManager brands={brands} canManage={can(me, PlatformPermission.CATALOG_MANAGE)} />
    </>
  );
}
