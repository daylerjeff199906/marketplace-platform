import type { Metadata } from 'next';
import { notFound } from 'next/navigation';
import { PlatformPermission } from '@marketplace/contracts';
import { PageHeader } from '@marketplace/ui';
import { CreateBusinessForm } from '../../../../components/create-business-form';
import { can, requireAdmin } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Crear negocio' };

export default async function NewBusinessPage() {
  const me = await requireAdmin();
  if (!can(me, PlatformPermission.MERCHANTS_REVIEW)) notFound();
  return (
    <>
      <PageHeader
        title="Crear negocio"
        description="El negocio queda aprobado y su titular recibe un enlace para activar su cuenta. Después sube sus productos con precios y los publica."
        breadcrumb={[{ label: 'Comercios', href: '/merchants' }, { label: 'Crear negocio' }]}
      />
      <CreateBusinessForm />
    </>
  );
}
