import type { Metadata } from 'next';
import { PageHeader } from '@marketplace/ui';
import { MerchantPermission, merchantRoleHas } from '@marketplace/contracts';
import { VerificationPanel } from '../../../../components/verification-panel';
import { getConfig, requireMerchant } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Verificación' };

export default async function VerificationPage() {
  const { merchant } = await requireMerchant();
  const catalog = (await getConfig())?.salesMode === 'catalog';
  return (
    <>
      <PageHeader
        title="Verificación"
        description={
          catalog
            ? 'Verifica tu identidad para mostrar la insignia y ganar la confianza de tus clientes.'
            : 'Verifica tu identidad para habilitar las ventas y ganar la confianza de tus compradores.'
        }
        breadcrumb={[{ label: 'Configuración' }, { label: 'Verificación' }]}
      />
      <VerificationPanel
        merchant={merchant}
        canEdit={merchantRoleHas(merchant.myRole, MerchantPermission.MERCHANT_UPDATE)}
        catalogMode={catalog}
      />
    </>
  );
}
