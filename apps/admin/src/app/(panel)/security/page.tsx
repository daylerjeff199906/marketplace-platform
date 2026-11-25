import type { Metadata } from 'next';
import { PageHeader } from '@marketplace/ui';
import { MfaManager } from '../../../components/mfa-manager';
import { requireAdmin, serverApi } from '../../../lib/api';

export const metadata: Metadata = { title: 'Seguridad de la cuenta' };

export default async function SecurityPage() {
  await requireAdmin();
  const status = await (await serverApi()).auth.mfa.status();
  return (
    <>
      <PageHeader
        title="Seguridad de la cuenta"
        description="Protege el acceso al panel con un segundo factor."
      />
      <MfaManager status={status} />
    </>
  );
}
