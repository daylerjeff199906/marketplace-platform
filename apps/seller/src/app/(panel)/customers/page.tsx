import type { Metadata } from 'next';
import Link from 'next/link';
import { Alert, PageHeader, Pagination, buttonClasses } from '@marketplace/ui';
import { CustomerManager } from '../../../components/customer-manager';
import { requireMerchant, serverApi } from '../../../lib/api';
import { buildHref } from '../../../lib/catalog';

export const metadata: Metadata = { title: 'Clientes' };

type SearchParams = Promise<{
  q?: string;
  source?: string;
  archived?: string;
  page?: string;
}>;

const selectClasses = 'block rounded-input border border-mist bg-snow px-3.5 py-2.5';

export default async function CustomersPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const source = sp.source === 'MANUAL' || sp.source === 'PUBLIC_INQUIRY' ? sp.source : undefined;
  const archived = sp.archived === 'true' ? 'true' : undefined;
  const { merchant } = await requireMerchant();
  const api = await serverApi();
  const result = await api.seller.customers({
    page,
    pageSize: 25,
    ...(sp.q ? { q: sp.q } : {}),
    ...(source ? { source } : {}),
    ...(archived ? { archived } : {}),
  });
  const canWrite = merchant.myPermissions.includes('customers:write');
  const filters = { q: sp.q, source, archived };
  const hasFilters = Boolean(sp.q || source || archived);

  return (
    <>
      <PageHeader
        title="Clientes"
        description="Tu libreta de clientes: los que registras tú y los que te escriben desde tu tienda pública. Solo tu negocio los ve."
        breadcrumb={[{ label: 'Contactos' }, { label: 'Clientes' }]}
      />
      {!canWrite ? (
        <Alert tone="info" className="mb-4">
          Tu rol permite consultar clientes; solo propietarios y gerentes pueden crearlos o
          editarlos.
        </Alert>
      ) : null}
      <dl className="mb-4 grid grid-cols-3 gap-3 text-sm">
        {[
          ['Activos', result.totals.active],
          ['Desde tu tienda', result.totals.fromStore],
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
            placeholder="Nombre, teléfono o correo"
            className={`${selectClasses} w-full`}
          />
        </div>
        <div>
          <label htmlFor="source" className="mb-1 block text-sm font-medium">
            Origen
          </label>
          <select id="source" name="source" defaultValue={source ?? ''} className={selectClasses}>
            <option value="">Todos</option>
            <option value="MANUAL">Registrados por ti</option>
            <option value="PUBLIC_INQUIRY">Desde tu tienda</option>
          </select>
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
          <Link href="/customers" className={buttonClasses('ghost')}>
            Limpiar
          </Link>
        ) : null}
      </form>
      <CustomerManager rows={result.data} canWrite={canWrite} hasFilters={hasFilters} />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/customers', { ...filters, page: p })}
      />
    </>
  );
}
