import type { Metadata } from 'next';
import Link from 'next/link';
import { ApiError } from '@marketplace/api-client';
import { MERCHANT_STATUS_LABELS, MerchantStatus, PlatformPermission } from '@marketplace/contracts';
import {
  Alert,
  EmptyState,
  PageHeader,
  Pagination,
  buttonClasses,
  FilterBar,
  FilterSearch,
  FilterSelect,
  FilterInput,
} from '@marketplace/ui';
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
      <FilterBar clearHref={hasFilters ? '/merchants' : undefined}>
        <FilterSearch
          placeholder="Buscar por nombre, identificador o correo del propietario"
          defaultValue={sp.q}
        />
        <FilterSelect
          name="status"
          label="Estado"
          defaultValue={sp.status}
          options={Object.values(MerchantStatus).map((s) => ({
            value: s,
            label: MERCHANT_STATUS_LABELS[s],
          }))}
        />
        <FilterSelect
          name="type"
          label="Tipo"
          defaultValue={sp.type}
          options={[
            { value: 'PLATFORM', label: 'Plataforma' },
            { value: 'THIRD_PARTY', label: 'Tercero' },
          ]}
        />
        <FilterSelect
          name="verification"
          label="Verificación"
          defaultValue={sp.verification}
          options={[
            { value: 'UNVERIFIED', label: 'Sin verificar' },
            { value: 'IDENTITY_VERIFIED', label: 'Identidad verificada' },
            { value: 'BUSINESS_VERIFIED', label: 'Negocio verificado' },
          ]}
        />
        <FilterSelect
          name="payments"
          label="Cuenta de cobro"
          defaultValue={sp.payments}
          options={[
            { value: 'yes', label: 'Conectada' },
            { value: 'no', label: 'Sin conectar' },
          ]}
        />
        <FilterInput
          name="from"
          type="date"
          label="Alta desde"
          prefix="Alta desde"
          defaultValue={sp.from}
          className="w-32"
        />
        <FilterInput
          name="to"
          type="date"
          label="Alta hasta"
          prefix="Hasta"
          defaultValue={sp.to}
          className="w-32"
        />
      </FilterBar>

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
