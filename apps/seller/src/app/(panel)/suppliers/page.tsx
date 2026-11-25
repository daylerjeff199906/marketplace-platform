import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert, PageHeader, Pagination, buttonClasses } from '@marketplace/ui';
import { SupplierManager } from '../../../components/supplier-manager';
import { requireMerchant, serverApi } from '../../../lib/api';
import { buildHref } from '../../../lib/catalog';

export const metadata: Metadata = { title: 'Proveedores' };

type SearchParams = Promise<{ q?: string; archived?: string; page?: string }>;

const selectClasses = 'block rounded-input border border-mist bg-snow px-3.5 py-2.5';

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
      <form
        method="get"
        role="search"
        className="mb-4 flex flex-wrap items-end gap-3 rounded-panel border border-cloud bg-snow p-4"
      >
        <div className="min-w-[220px] flex-1">
          <label htmlFor="q" className="mb-1 block text-sm font-medium">
            Buscar
          </label>
          <input
            id="q"
            name="q"
            defaultValue={sp.q ?? ''}
            placeholder="Nombre, RUC, contacto o teléfono"
            className={`${selectClasses} w-full`}
          />
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="archived"
            value="true"
            defaultChecked={archived === 'true'}
            className="size-5 accent-obsidian"
          />
          Ver archivados
        </label>
        <button type="submit" className={buttonClasses('primary')}>
          Filtrar
        </button>
        {hasFilters ? (
          <Link href="/suppliers" className={buttonClasses('ghost')}>
            Limpiar
          </Link>
        ) : null}
      </form>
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
