import type { Metadata } from 'next';
import { Alert, PageHeader } from '@marketplace/ui';
import { PickupSettings } from '../../../../components/pickup-settings';
import { ShippingRatesManager } from '../../../../components/shipping-rates-manager';
import { requireMerchant, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Tarifas de envío' };

export default async function ShippingSettingsPage() {
  const { merchant } = await requireMerchant();
  const api = await serverApi();
  const [rates, store] = await Promise.all([api.seller.shippingRates(), api.seller.store()]);
  const canManage = merchant.myPermissions.includes('shipping:manage');
  return (
    <>
      <PageHeader
        title="Tarifas de envío"
        description="Define cuánto cobras por despachar a cada departamento, con recargo opcional por peso. Si no hay tarifa para un destino, no despachas allí (salvo recojo en tienda)."
        breadcrumb={[{ label: 'Configuración' }, { label: 'Envíos' }]}
      />
      {!canManage ? (
        <Alert tone="info" className="mb-4">
          Tu rol permite consultar las tarifas; solo propietarios y gerentes pueden modificarlas.
        </Alert>
      ) : null}
      {rates.length === 0 ? (
        <Alert tone="warn" title="Aún no despachas a ningún destino" className="mb-4">
          Los compradores no podrán confirmar pedidos de tus productos hasta que configures al menos
          una tarifa.
        </Alert>
      ) : null}
      <PickupSettings store={store} canEdit={merchant.myPermissions.includes('merchant:update')} />
      <ShippingRatesManager rates={rates} canManage={canManage} />
    </>
  );
}
