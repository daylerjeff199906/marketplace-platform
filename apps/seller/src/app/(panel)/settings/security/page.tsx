import type { Metadata } from 'next';
import { Alert, PageHeader } from '@marketplace/ui';
import { SecurityPanel } from '../../../../components/security-panel';
import { requireSession, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Seguridad' };

export default async function SecurityPage() {
  const [sessions, me] = await Promise.all([
    (await serverApi()).account.sessions(),
    requireSession(),
  ]);
  return (
    <>
      <PageHeader
        title="Seguridad"
        description="Protege tu cuenta: cambia tu contraseña y revisa dónde tienes sesiones abiertas."
        breadcrumb={[{ label: 'Configuración' }, { label: 'Seguridad' }]}
      />
      <Alert tone="info" className="mb-4">
        Al cambiar tu contraseña se cierran tus demás sesiones, incluidas las de la tienda y el
        backoffice. La verificación en dos pasos (MFA) se habilitará próximamente.
      </Alert>
      <SecurityPanel
        sessions={sessions}
        hasPassword={me.hasPassword}
        googleLinked={me.googleLinked}
      />
    </>
  );
}
