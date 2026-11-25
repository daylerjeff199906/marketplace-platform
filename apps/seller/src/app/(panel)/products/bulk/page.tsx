import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert, PageHeader } from '@marketplace/ui';
import { BulkListings } from '../../../../components/bulk-listings';
import { BulkProducts } from '../../../../components/bulk-products';
import { requireMerchant, serverApi } from '../../../../lib/api';
import { flattenCategories } from '../../../../lib/catalog';

export const metadata: Metadata = { title: 'Carga masiva' };

const TABS = [
  ['nuevos', 'Productos nuevos'],
  ['actualizar', 'Actualizar precio y stock'],
] as const;

export default async function BulkPage({
  searchParams,
}: {
  searchParams: Promise<{ modo?: string }>;
}) {
  const { merchant } = await requireMerchant();
  const mode = (await searchParams).modo === 'actualizar' ? 'actualizar' : 'nuevos';
  const api = await serverApi();
  const [warehouses, tree] = await Promise.all([
    api.seller.warehouses(),
    mode === 'nuevos' ? api.public.categories(false) : Promise.resolve([]),
  ]);
  const canWrite =
    merchant.myPermissions.includes('catalog:write') && merchant.status === 'APPROVED';
  const active = warehouses.filter((w) => w.isActive);
  return (
    <>
      <PageHeader
        title="Carga masiva"
        description="Sube muchos productos o actualiza muchos precios a la vez con una plantilla CSV; antes de aplicar verás una previsualización."
        breadcrumb={[
          { label: 'Catálogo' },
          { label: 'Publicaciones', href: '/products' },
          { label: 'Carga masiva' },
        ]}
      />
      <nav aria-label="Tipo de carga" className="mb-4 flex flex-wrap gap-1 border-b border-cloud">
        {TABS.map(([key, label]) => (
          <Link
            key={key}
            href={`/products/bulk?modo=${key}`}
            aria-current={mode === key ? 'page' : undefined}
            className={`-mb-px border-b-2 px-4 py-2.5 text-[14px] ${mode === key ? 'border-obsidian font-medium text-obsidian' : 'border-transparent text-steel hover:text-obsidian'}`}
          >
            {label}
          </Link>
        ))}
      </nav>
      {!canWrite ? (
        <Alert tone="info" className="mb-4">
          Solo propietarios y gerentes de una tienda aprobada pueden aplicar cambios. Puedes
          descargar las plantillas y validar tu archivo.
        </Alert>
      ) : null}
      {mode === 'nuevos' ? (
        <BulkProducts
          warehouses={active}
          categories={flattenCategories(tree).map((c) => c.label.replace(/^—\s*/, ''))}
          canWrite={canWrite}
        />
      ) : (
        <BulkListings warehouses={active} canWrite={canWrite} />
      )}
    </>
  );
}
