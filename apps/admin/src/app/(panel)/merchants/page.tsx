import type { Metadata } from 'next';
import Link from 'next/link';
import { ApiError } from '@marketplace/api-client';
import { MERCHANT_STATUS_LABELS, MerchantStatus, PlatformPermission } from '@marketplace/contracts';
import { Alert, EmptyState, PageHeader, Pagination, buttonClasses } from '@marketplace/ui';
import { MerchantsTable } from '../../../components/merchants-table';
import { buildHref, can, requireAdmin, serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Comercios' };

type SearchParams = Promise<{
  q?: string;
  status?: string;
  type?: string;
  verification?: string;
  payments?: string;
  from?: string;
  to?: string;
  page?: string;
}>;

export default async function MerchantsPage({ searchParams }: { searchParams: SearchParams }) {
  const me = await requireAdmin();
  const sp = await searchParams;
  const page = Math.max(1, Number(sp.page) || 1);
  const filters = {
    q: sp.q,
    status: sp.status,
    type: sp.type,
    verification: sp.verification,
    payments: sp.payments,
    from: sp.from,
    to: sp.to,
  };

  let result;
  try {
    result = await (await serverApi()).admin.merchants({ ...filters, page, pageSize: 20 });
  } catch (e) {
    if (e instanceof ApiError && e.status === 400) {
      return (
        <>
          <PageHeader title="Comercios" />
          <Alert tone="err" title="Filtros no válidos">
            Revisa los parámetros de búsqueda.{' '}
            <Link className="underline" href="/merchants">
              Limpiar filtros
            </Link>
          </Alert>
        </>
      );
    }
    throw e;
  }
  const hasFilters = Object.values(filters).some(Boolean);

  return (
    <>
      <PageHeader
        title="Comercios"
        description="Tienda de la plataforma y vendedores externos. El RUC se muestra enmascarado salvo con permiso."
        breadcrumb={[{ label: 'Comercios' }]}
        actions={
          can(me, PlatformPermission.MERCHANTS_REVIEW) ? (
            <Link href="/merchants/new" className={buttonClasses('primary')}>
              Crear negocio
            </Link>
          ) : undefined
        }
      />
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
            placeholder="Nombre, identificador o correo del propietario"
            className="block w-full rounded-input border border-mist bg-snow px-3.5 py-2.5"
          />
        </div>
        <div>
          <label htmlFor="status" className="mb-1 block text-sm font-medium">
            Estado
          </label>
          <select
            id="status"
            name="status"
            defaultValue={sp.status ?? ''}
            className="block rounded-input border border-mist bg-snow px-3.5 py-2.5"
          >
            <option value="">Todos</option>
            {Object.values(MerchantStatus).map((s) => (
              <option key={s} value={s}>
                {MERCHANT_STATUS_LABELS[s]}
              </option>
            ))}
          </select>
        </div>
        <div>
          <label htmlFor="type" className="mb-1 block text-sm font-medium">
            Tipo
          </label>
          <select
            id="type"
            name="type"
            defaultValue={sp.type ?? ''}
            className="block rounded-input border border-mist bg-snow px-3.5 py-2.5"
          >
            <option value="">Todos</option>
            <option value="PLATFORM">Plataforma</option>
            <option value="THIRD_PARTY">Tercero</option>
          </select>
        </div>
        <div>
          <label htmlFor="verification" className="mb-1 block text-sm font-medium">
            Verificación
          </label>
          <select
            id="verification"
            name="verification"
            defaultValue={sp.verification ?? ''}
            className="block rounded-input border border-mist bg-snow px-3.5 py-2.5"
          >
            <option value="">Todas</option>
            <option value="UNVERIFIED">Sin verificar</option>
            <option value="IDENTITY_VERIFIED">Identidad verificada</option>
            <option value="BUSINESS_VERIFIED">Negocio verificado</option>
          </select>
        </div>
        <div>
          <label htmlFor="payments" className="mb-1 block text-sm font-medium">
            Cuenta de cobro
          </label>
          <select
            id="payments"
            name="payments"
            defaultValue={sp.payments ?? ''}
            className="block rounded-input border border-mist bg-snow px-3.5 py-2.5"
          >
            <option value="">Todas</option>
            <option value="yes">Conectada</option>
            <option value="no">Sin conectar</option>
          </select>
        </div>
        <div>
          <label htmlFor="from" className="mb-1 block text-sm font-medium">
            Alta desde
          </label>
          <input
            id="from"
            name="from"
            type="date"
            defaultValue={sp.from ?? ''}
            className="block rounded-input border border-mist bg-snow px-3.5 py-2.5"
          />
        </div>
        <div>
          <label htmlFor="to" className="mb-1 block text-sm font-medium">
            Alta hasta
          </label>
          <input
            id="to"
            name="to"
            type="date"
            defaultValue={sp.to ?? ''}
            className="block rounded-input border border-mist bg-snow px-3.5 py-2.5"
          />
        </div>
        <button type="submit" className={buttonClasses('primary')}>
          Filtrar
        </button>
        {hasFilters ? (
          <Link href="/merchants" className={buttonClasses('ghost')}>
            Limpiar
          </Link>
        ) : null}
      </form>

      <MerchantsTable
        rows={result.data}
        empty={
          <EmptyState
            title={
              hasFilters
                ? 'Ningún comercio coincide con los filtros'
                : 'Aún no hay comercios registrados'
            }
            description={
              hasFilters
                ? 'Prueba con otros criterios o limpia los filtros.'
                : 'Crea el primer negocio con el botón «Crear negocio»; su titular recibirá un enlace de activación.'
            }
          />
        }
      />
      <Pagination
        page={result.meta.page}
        totalPages={result.meta.totalPages}
        total={result.meta.total}
        hrefFor={(p) => buildHref('/merchants', { ...filters, page: p })}
      />
    </>
  );
}
