import type { Metadata } from 'next';
import {
  Alert,
  PageHeader,
  Pagination,
  FilterBar,
  FilterSearch,
  FilterSelect,
  FilterCheck,
} from '@marketplace/ui';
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
      <FilterBar clearHref={hasFilters ? '/customers' : undefined}>
        <FilterSearch
          placeholder="Buscar por nombre, teléfono, correo o documento"
          defaultValue={sp.q}
        />
        <FilterSelect
          name="source"
          label="Origen"
          defaultValue={source}
          options={[
            { value: 'MANUAL', label: 'Registrados por ti' },
            { value: 'PUBLIC_INQUIRY', label: 'Desde tu tienda' },
          ]}
        />
        <FilterCheck name="archived" label="Ver archivados" defaultChecked={archived === 'true'} />
      </FilterBar>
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
