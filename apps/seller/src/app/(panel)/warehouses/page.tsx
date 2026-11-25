import type { Metadata } from 'next';
import { Alert, PageHeader } from '@marketplace/ui';
import { WarehouseManager } from '../../../components/warehouse-manager';
import { requireMerchant, serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Almacenes' };

export default async function WarehousesPage() {
  const { merchant } = await requireMerchant();
  const warehouses = await (await serverApi()).seller.warehouses();
  const canManage =
    merchant.myPermissions.includes('warehouse:manage') && merchant.status === 'APPROVED';
  return (
    <>
      <PageHeader
        title="Almacenes"
        description="Lugares desde donde despachas. El stock de cada oferta se lleva por almacén."
        breadcrumb={[{ label: 'Catálogo' }, { label: 'Almacenes' }]}
      />
      {!merchant.myPermissions.includes('warehouse:manage') ? (
        <Alert tone="info" className="mb-4">
          Tu rol permite consultar almacenes; solo propietarios y gerentes pueden crearlos o
          editarlos.
        </Alert>
      ) : null}
      <WarehouseManager warehouses={warehouses} canManage={canManage} />
    </>
  );
}
