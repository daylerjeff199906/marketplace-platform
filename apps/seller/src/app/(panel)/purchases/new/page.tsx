import type { Metadata } from 'next';
import { Alert, PageHeader } from '@marketplace/ui';
import { PurchaseForm } from '../../../../components/purchase-form';
import { requireMerchant, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Nueva compra' };

type SearchParams = Promise<{ supplierId?: string }>;

/** Fecha de hoy en Lima (AAAA-MM-DD): la compra se anota con la fecha local del negocio. */
const todayInLima = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());

export default async function NewPurchasePage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const { merchant } = await requireMerchant();
  const api = await serverApi();
  const [suppliers, warehouses] = await Promise.all([
    api.seller.suppliers({ page: 1, pageSize: 100 }),
    api.seller.warehouses(),
  ]);
  const canWrite = merchant.myPermissions.includes('purchases:write');
  const initialSupplierId = suppliers.data.some((s) => s.id === sp.supplierId)
    ? sp.supplierId
    : undefined;
  return (
    <>
      <PageHeader
        title="Nueva compra"
        description="Anota lo que te entregó tu proveedor. Al registrarla, las cantidades suman a tu inventario."
        breadcrumb={[
          { label: 'Catálogo' },
          { label: 'Compras', href: '/purchases' },
          { label: 'Nueva' },
        ]}
      />
      {canWrite ? (
        <PurchaseForm
          suppliers={suppliers.data}
          warehouses={warehouses}
          today={todayInLima()}
          {...(initialSupplierId ? { initialSupplierId } : {})}
        />
      ) : (
        <Alert tone="info">Tu rol no permite registrar compras.</Alert>
      )}
    </>
  );
}
