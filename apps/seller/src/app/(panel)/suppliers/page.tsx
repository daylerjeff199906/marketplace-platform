import type { Metadata } from 'next';
import {
  Alert,
  PageHeader,
  Pagination,
  FilterBar,
  FilterSearch,
  FilterCheck,
} from '@marketplace/ui';
import { SupplierManager } from '../../../components/supplier-manager';
import { requireMerchant, serverApi } from '../../../lib/api';
import { buildHref } from '../../../lib/catalog';

export const metadata: Metadata = { title: 'Proveedores' };

type SearchParams = Promise<{ q?: string; archived?: string; page?: string }>;

export default async function SuppliersPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const archived = sp.archived === 'true' ? 'true' : undefined;
  const { merchant } = await requireMerchant();
  const result = await (
    await serverApi()
  ).seller.suppliers({
    page,
    pageSize: 25,
    ...(sp.q ? { q: sp.q } : {}),
    ...(archived ? { archived } : {}),
  });
  const canWrite = merchant.myPermissions.includes('suppliers:write');
  const canBuy = merchant.myPermissions.includes('purchases:write');
  const hasFilters = Boolean(sp.q || archived);

  return (
    <>
      <PageHeader
        title="Proveedores"
        description="A quiénes les compras mercadería. Al registrar una compra, lo recibido suma a tu inventario."
        breadcrumb={[{ label: 'Contactos' }, { label: 'Proveedores' }]}
      />
      {!canWrite ? (
        <Alert tone="info" className="mb-4">
          Tu rol permite consultar proveedores; solo propietarios y gerentes los crean o editan.
        </Alert>
      ) : null}
      <dl className="mb-4 grid grid-cols-2 gap-3 text-sm">
        {[
          ['Activos', result.totals.active],
          ['Archivados', result.totals.archived],
        ].map(([label, value]) => (
          <div key={label} className="rounded-panel border border-cloud bg-snow px-4 py-3">
            <dt className="text-steel">{label}</dt>
            <dd className="text-xl font-semibold tabular-nums">{value}</dd>
          </div>
        ))}
      </dl>
      <FilterBar clearHref={hasFilters ? '/suppliers' : undefined}>
        <FilterSearch
          placeholder="Buscar por nombre, RUC, contacto o teléfono"
          defaultValue={sp.q}
        />
        <FilterCheck name="archived" label="Ver archivados" defaultChecked={archived === 'true'} />
      </FilterBar>
      <SupplierManager
        rows={result.data}
        canWrite={canWrite}
        canBuy={canBuy}
        hasFilters={hasFilters}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/suppliers', { q: sp.q, archived, page: p })}
      />
    </>
  );
}
