import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { PageHeader } from '@marketplace/ui';
import { SaleReview } from '../../../../../components/sale-review';
import { requireMerchant, serverApi } from '../../../../../lib/api';
import { todayInLima } from '../../../../../lib/dates';

export const metadata: Metadata = { title: 'Confirmar venta' };

export default async function ConfirmSalePage() {
  const { merchant } = await requireMerchant();
  if (!merchant.myPermissions.includes('sales:write')) redirect('/sales');
  const warehouses = await (await serverApi()).seller.warehouses();
  return (
    <>
      <PageHeader
        title="Confirmar venta"
        description="Revisa el detalle. Al confirmar se registra la venta y se descuenta el stock."
        breadcrumb={[
          { label: 'Ventas' },
          { label: 'Ventas directas', href: '/sales' },
          { label: 'Nueva', href: '/sales/new' },
          { label: 'Confirmar' },
        ]}
      />
      <SaleReview warehouses={warehouses.filter((w) => w.isActive)} today={todayInLima()} />
    </>
  );
}
