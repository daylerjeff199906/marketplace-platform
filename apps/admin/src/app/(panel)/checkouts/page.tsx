import type { Metadata } from 'next';
import Link from 'next/link';
import {
  CHECKOUT_STATUS_LABELS,
  formatMinor,
  type AdminCheckoutRowDto,
} from '@marketplace/contracts';
import {
  CheckoutStatusBadge,
  DataTable,
  EmptyState,
  PageHeader,
  Pagination,
  FilterBar,
  FilterSearch,
  FilterSelect,
  optionsFrom,
} from '@marketplace/ui';
import { buildHref, requireAdmin, serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Checkouts' };

type SearchParams = Promise<{ status?: string; q?: string; page?: string }>;
const fmt = (iso: string) =>
  new Date(iso).toLocaleString('es-PE', { dateStyle: 'medium', timeStyle: 'short' });

export default async function AdminCheckoutsPage({ searchParams }: { searchParams: SearchParams }) {
  await requireAdmin();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const filters = { status: sp.status, q: sp.q };
  const hasFilters = Boolean(sp.status || sp.q);
  const result = await (await serverApi()).admin.checkouts({ ...filters, page, pageSize: 20 });
  return (
    <>
      <PageHeader
        title="Checkouts"
        description="Cada checkout agrupa los pedidos de un comprador por vendedor. «Pagado parcialmente» muestra cuántos subpedidos ya se cobraron."
        breadcrumb={[{ label: 'Operaciones' }, { label: 'Checkouts' }]}
      />
      <FilterBar clearHref={hasFilters ? '/checkouts' : undefined}>
        <FilterSearch
          label="Comprador"
          placeholder="Comprador: nombre o correo"
          defaultValue={sp.q}
        />
        <FilterSelect
          name="status"
          label="Estado"
          defaultValue={sp.status}
          options={optionsFrom(CHECKOUT_STATUS_LABELS)}
        />
      </FilterBar>
      <DataTable<AdminCheckoutRowDto>
        caption="Checkouts"
        rows={result.data}
        rowKey={(c) => c.id}
        empty={
          <EmptyState title={hasFilters ? 'Ningún checkout coincide' : 'Aún no hay checkouts'} />
        }
        columns={[
          {
            key: 'id',
            header: 'Checkout',
            cell: (c) => (
              <Link
                href={`/checkouts/${c.id}`}
                className="font-medium underline-offset-2 hover:underline"
              >
                {c.id.slice(0, 8)}…
              </Link>
            ),
          },
          {
            key: 'b',
            header: 'Comprador',
            cell: (c) => (
              <span>
                {c.buyerName}
                <span className="block text-[13px] text-fog">{c.buyerEmail}</span>
              </span>
            ),
          },
          {
            key: 'o',
            header: 'Pedidos (pagados)',
            className: 'tabular-nums',
            cell: (c) => `${c.ordersCount} (${c.paidOrdersCount})`,
          },
          {
            key: 't',
            header: 'Total',
            className: 'tabular-nums',
            cell: (c) => formatMinor(c.totalMinor),
          },
          { key: 'e', header: 'Vence', cell: (c) => fmt(c.expiresAt) },
          { key: 's', header: 'Estado', cell: (c) => <CheckoutStatusBadge status={c.status} /> },
        ]}
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/checkouts', { ...filters, page: p })}
      />
    </>
  );
}
