import type { Metadata } from 'next';
import Link from 'next/link';
import { MOVEMENT_TYPE_LABELS, type InventoryMovementDto } from '@marketplace/contracts';
import {
  Alert,
  DataTable,
  EmptyState,
  PageHeader,
  Pagination,
  buttonClasses,
} from '@marketplace/ui';
import { InventoryManager } from '../../../components/inventory-manager';
import { requireMerchant, serverApi } from '../../../lib/api';
import { attrs, buildHref } from '../../../lib/catalog';

export const metadata: Metadata = { title: 'Inventario' };

type SearchParams = Promise<{
  view?: string;
  q?: string;
  warehouseId?: string;
  lowStock?: string;
  page?: string;
}>;

const selectClasses = 'block rounded-input border border-mist bg-snow px-3.5 py-2.5';

export default async function InventoryPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const view = sp.view === 'movements' ? 'movements' : 'stock';
  const page = Math.max(1, Number(sp.page) || 1);
  const { merchant } = await requireMerchant();
  const api = await serverApi();
  const canWrite = merchant.myPermissions.includes('inventory:write');
  const warehouses = await api.seller.warehouses();
  const filters = { view, q: sp.q, warehouseId: sp.warehouseId, lowStock: sp.lowStock };
  const hasFilters = Boolean(sp.q || sp.warehouseId || sp.lowStock);

  const tabs = (
    <nav aria-label="Vista" className="mb-4 flex gap-2">
      {[
        ['stock', 'Existencias'],
        ['movements', 'Movimientos'],
      ].map(([key, label]) => (
        <Link
          key={key}
          href={buildHref('/inventory', { view: key })}
          aria-current={view === key ? 'page' : undefined}
          className={buttonClasses(view === key ? 'primary' : 'secondary', 'sm')}
        >
          {label}
        </Link>
      ))}
    </nav>
  );

  const header = (
    <PageHeader
      title="Inventario"
      description="Existencias por oferta y almacén. Disponible = físico − reservado; las reservas las gestiona el checkout y no se editan a mano."
      breadcrumb={[{ label: 'Catálogo' }, { label: 'Inventario' }]}
    />
  );

  if (view === 'movements') {
    const result = await api.seller.movements({ page, pageSize: 25, warehouseId: sp.warehouseId });
    return (
      <>
        {header}
        {tabs}
        <DataTable<InventoryMovementDto>
          caption="Libro de movimientos de inventario"
          rows={result.data}
          rowKey={(m) => m.id}
          empty={
            <EmptyState
              title="Aún no hay movimientos"
              description="Cada ingreso, ajuste, transferencia o venta queda registrado aquí."
            />
          }
          columns={[
            {
              key: 'date',
              header: 'Fecha',
              cell: (m) => new Date(m.createdAt).toLocaleString('es-PE'),
            },
            { key: 'sku', header: 'SKU', cell: (m) => m.sellerSku },
            { key: 'wh', header: 'Almacén', cell: (m) => m.warehouseName },
            { key: 'type', header: 'Tipo', cell: (m) => MOVEMENT_TYPE_LABELS[m.type] },
            {
              key: 'qty',
              header: 'Cantidad',
              className: 'tabular-nums',
              cell: (m) => (m.quantity > 0 ? `+${m.quantity}` : String(m.quantity)),
            },
            {
              key: 'after',
              header: 'Saldo físico',
              className: 'tabular-nums',
              cell: (m) => m.onHandAfter,
            },
            { key: 'reason', header: 'Motivo', cell: (m) => m.reason ?? '—' },
            { key: 'actor', header: 'Responsable', cell: (m) => m.actorName ?? 'Sistema' },
          ]}
        />
        <Pagination
          page={result.meta.page}
          totalPages={result.meta.totalPages}
          total={result.meta.total}
          hrefFor={(p) => buildHref('/inventory', { ...filters, page: p })}
        />
      </>
    );
  }

  const [stock, allListings] = await Promise.all([
    api.seller.inventory({
      page,
      pageSize: 25,
      ...(sp.q ? { q: sp.q } : {}),
      ...(sp.warehouseId ? { warehouseId: sp.warehouseId } : {}),
      ...(sp.lowStock ? { lowStock: 'true' } : {}),
    }),
    api.seller.listings({ page: 1, pageSize: 100 }),
  ]);
  const listingOptions = allListings.data.map((l) => ({
    id: l.id,
    label: `${l.product.name} · ${attrs(l.variantAttributes)} · ${l.sellerSku}`,
  }));
  const withoutStock = allListings.data.filter((l) => l.stock.onHand === 0);

  return (
    <>
      {header}
      {tabs}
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
            placeholder="SKU o nombre del producto"
            className={`${selectClasses} w-full`}
          />
        </div>
        <div>
          <label htmlFor="warehouseId" className="mb-1 block text-sm font-medium">
            Almacén
          </label>
          <select
            id="warehouseId"
            name="warehouseId"
            defaultValue={sp.warehouseId ?? ''}
            className={selectClasses}
          >
            <option value="">Todos</option>
            {warehouses.map((w) => (
              <option key={w.id} value={w.id}>
                {w.name}
              </option>
            ))}
          </select>
        </div>
        <label className="flex min-h-11 items-center gap-2 text-sm">
          <input
            type="checkbox"
            name="lowStock"
            value="true"
            defaultChecked={sp.lowStock === 'true'}
            className="size-5 accent-obsidian"
          />
          Solo stock bajo
        </label>
        <button type="submit" className={buttonClasses('primary')}>
          Filtrar
        </button>
        {hasFilters ? (
          <Link href="/inventory" className={buttonClasses('ghost')}>
            Limpiar
          </Link>
        ) : null}
      </form>

      {merchant.status === 'SUSPENDED' ? (
        <Alert tone="warn" className="mb-4" title="Comercio suspendido">
          Puedes seguir moviendo stock para atender obligaciones existentes; tus ofertas no se
          muestran en la tienda.
        </Alert>
      ) : null}

      <InventoryManager
        rows={stock.data}
        warehouses={warehouses}
        listings={listingOptions}
        canWrite={canWrite}
      />
      <Pagination
        page={stock.meta.page}
        totalPages={stock.meta.totalPages}
        total={stock.meta.total}
        hrefFor={(p) => buildHref('/inventory', { ...filters, page: p })}
      />

      {withoutStock.length > 0 && !hasFilters ? (
        <section aria-labelledby="sin-stock" className="mt-8">
          <h2 id="sin-stock" className="mb-2 text-lg font-semibold">
            Ofertas sin stock registrado
          </h2>
          <p className="mb-3 text-steel">
            Estas ofertas aún no tienen existencias. Registra una compra o usa «Ingresar stock»; con
            ventas en línea, una oferta sin stock no se puede comprar.
          </p>
          <ul className="divide-y divide-cloud rounded-panel border border-cloud bg-snow">
            {withoutStock.map((l) => (
              <li
                key={l.id}
                className="flex flex-wrap items-center justify-between gap-2 px-4 py-3"
              >
                <span>
                  <span className="font-medium">{l.product.name}</span>
                  <span className="block text-[13px] text-fog">
                    {attrs(l.variantAttributes)} · SKU {l.sellerSku}
                  </span>
                </span>
                <Link href={`/products/${l.id}/edit`} className={buttonClasses('ghost', 'sm')}>
                  Ver oferta
                </Link>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}
