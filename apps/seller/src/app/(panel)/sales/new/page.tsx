import type { Metadata } from 'next';
import { Alert, PageHeader } from '@marketplace/ui';
import { SaleForm } from '../../../../components/sale-form';
import { requireMerchant, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Nueva venta' };

/** Fecha de hoy en Lima (AAAA-MM-DD): la venta se anota con la fecha local del negocio. */
const todayInLima = () =>
  new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Lima' }).format(new Date());

export default async function NewSalePage() {
  const { merchant } = await requireMerchant();
  const warehouses = await (await serverApi()).seller.warehouses();
  const canWrite = merchant.myPermissions.includes('sales:write');
  return (
    <>
      <PageHeader
        title="Nueva venta"
        description="Registra una venta de mostrador, WhatsApp o redes. Al guardarla, las cantidades se descuentan de tu inventario."
        breadcrumb={[
          { label: 'Ventas' },
          { label: 'Ventas directas', href: '/sales' },
          { label: 'Nueva' },
        ]}
      />
      {canWrite ? (
        <SaleForm warehouses={warehouses} today={todayInLima()} />
      ) : (
        <Alert tone="info">Tu rol no permite registrar ventas.</Alert>
      )}
    </>
  );
}
