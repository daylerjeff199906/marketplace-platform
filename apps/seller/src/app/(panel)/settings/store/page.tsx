import type { Metadata } from 'next';
import { PageHeader } from '@marketplace/ui';
import { StoreSettings } from '../../../../components/store-settings';
import { getConfig, requireMerchant, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Mi tienda' };

export default async function StorePage() {
  const { merchant } = await requireMerchant();
  const [store, config] = await Promise.all([(await serverApi()).seller.store(), getConfig()]);
  return (
    <>
      <PageHeader
        title="Mi tienda"
        description="Logo, WhatsApp, descripción y horario que ven tus clientes en la ficha de tu tienda."
        breadcrumb={[{ label: 'Configuración' }, { label: 'Mi tienda' }]}
      />
      <StoreSettings
        store={store}
        name={merchant.name}
        canEdit={merchant.myPermissions.includes('merchant:update')}
        catalogMode={config?.salesMode === 'catalog'}
      />
    </>
  );
}
