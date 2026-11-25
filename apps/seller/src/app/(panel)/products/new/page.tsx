import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import { Alert, PageHeader } from '@marketplace/ui';
import { ProductWizard } from '../../../../components/product-wizard';
import { getConfig, requireMerchant, serverApi } from '../../../../lib/api';
import { flattenCategories } from '../../../../lib/catalog';

export const metadata: Metadata = { title: 'Nueva publicación' };

type SearchParams = Promise<{ productId?: string }>;

export default async function NewProductPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const { merchant } = await requireMerchant();
  const config = await getConfig();
  const header = (
    <PageHeader
      title="Nueva publicación"
      description={
        config?.catalogModeration === 'off'
          ? 'Describe el producto, sube sus imágenes, ponle precio y publícalo: se mostrará de inmediato en la tienda.'
          : 'Describe el producto, sube sus imágenes, define precio y stock y envíalo a moderación.'
      }
      breadcrumb={[{ label: 'Publicaciones', href: '/products' }, { label: 'Nueva' }]}
    />
  );

  if (merchant.status !== 'APPROVED' || !merchant.myPermissions.includes('catalog:write')) {
    return (
      <>
        {header}
        <Alert tone="warn" title="No puedes crear publicaciones">
          {merchant.status !== 'APPROVED'
            ? 'Tu comercio debe estar aprobado y activo.'
            : 'Tu rol no permite crear publicaciones; pide a un gerente o al propietario que lo haga.'}
        </Alert>
      </>
    );
  }

  const api = await serverApi();
  let initialProduct = null;
  let initialListings: Awaited<ReturnType<typeof api.seller.listings>>['data'] = [];
  if (sp.productId) {
    try {
      initialProduct = await api.seller.product(sp.productId);
    } catch (e) {
      if (e instanceof ApiError && (e.status === 404 || e.status === 400)) notFound();
      throw e;
    }
    const variantIds = new Set(initialProduct.variants.map((v) => v.id));
    initialListings = (await api.seller.listings({ pageSize: 100 })).data.filter((l) =>
      variantIds.has(l.variantId),
    );
  }
  const [tree, brands, warehouses] = await Promise.all([
    api.public.categories(false),
    api.public.brands(),
    api.seller.warehouses(),
  ]);

  return (
    <>
      {header}
      <ProductWizard
        categories={flattenCategories(tree)}
        brands={brands.map((b) => ({ id: b.id, name: b.name }))}
        warehouses={warehouses}
        initialProduct={initialProduct}
        initialListings={initialListings}
        directPublish={config?.catalogModeration === 'off'}
        catalogMode={config?.salesMode === 'catalog'}
      />
    </>
  );
}
