import type { Metadata } from 'next';
import { redirect } from 'next/navigation';
import { ApiError } from '@marketplace/api-client';
import { Alert, PageHeader } from '@marketplace/ui';
import { TeamManager } from '../../../../components/team-manager';
import { requireMerchant, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Equipo' };

export default async function TeamPage() {
  const { merchant } = await requireMerchant();
  let data;
  try {
    data = await (await serverApi()).seller.team();
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) {
      return (
        <>
          <PageHeader title="Equipo" />
          <Alert tone="warn" title="Sin permiso">
            Tu rol no puede ver los miembros del comercio. Pide al propietario que te otorgue
            acceso.
          </Alert>
        </>
      );
    }
    if (e instanceof ApiError && e.status === 401) redirect('/ingresar');
    throw e;
  }
  return (
    <>
      <PageHeader
        title="Equipo"
        description="Personas con acceso a este comercio. El rol se valida en el servidor en cada acción."
        breadcrumb={[{ label: 'Configuración' }, { label: 'Equipo' }]}
      />
      <TeamManager
        members={data.members}
        invitations={data.invitations}
        canManage={merchant.myPermissions.includes('team:manage')}
      />
    </>
  );
}
