import type { Metadata } from 'next';
import { PageHeader } from '@marketplace/ui';
import { PaymentConnection } from '../../../../components/payment-connection';
import { requireMerchant, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Cuenta de cobro' };

type SearchParams = Promise<{ connected?: string; error?: string }>;

export default async function PaymentSettingsPage({
  searchParams,
}: {
  searchParams: SearchParams;
}) {
  const sp = await searchParams;
  const { merchant } = await requireMerchant();
  const connection = await (await serverApi()).seller.paymentConnection();
  return (
    <>
      <PageHeader
        title="Cuenta de cobro"
        description="Conecta tu cuenta del proveedor de pagos para recibir el dinero de tus ventas."
        breadcrumb={[{ label: 'Configuración' }, { label: 'Cuenta de cobro' }]}
      />
      <PaymentConnection
        connection={connection}
        canManage={merchant.myPermissions.includes('payments:connect')}
        flash={sp.connected ? 'connected' : sp.error ? 'error' : undefined}
      />
    </>
  );
}
