import type { Metadata } from 'next';
import { PlatformPermission } from '@marketplace/contracts';
import { PageHeader } from '@marketplace/ui';
import { CategoryManager } from '../../../../components/taxonomy-manager';
import { can, requireAdmin, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Categorías' };

export default async function CategoriesPage() {
  const me = await requireAdmin();
  const tree = await (await serverApi()).admin.categories();
  return (
    <>
      <PageHeader
        title="Categorías"
        description="Árbol jerárquico de hasta 3 niveles. No se permiten ciclos; una categoría con productos se oculta, no se elimina."
        breadcrumb={[{ label: 'Catálogo' }, { label: 'Categorías' }]}
      />
      <CategoryManager tree={tree} canManage={can(me, PlatformPermission.CATALOG_MANAGE)} />
    </>
  );
}
