import type { Metadata } from 'next';
import { ApiError } from '@marketplace/api-client';
import type { SellerDocumentDto } from '@marketplace/contracts';
import { Alert, PageHeader } from '@marketplace/ui';
import { MerchantChanges } from '../../../../components/merchant-changes';
import { requireMerchant, requireSession, serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Titular y RUC' };

export default async function ChangesPage() {
  const { merchant } = await requireMerchant();
  const me = await requireSession();
  const api = await serverApi();
  let changes;
  try {
    changes = await api.seller.merchantChanges();
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) {
      return (
        <>
          <PageHeader title="Titular y RUC" />
          <Alert tone="warn" title="Sin permiso">
            Solo el propietario y los gerentes pueden ver estos trámites.
          </Alert>
        </>
      );
    }
    throw e;
  }
  const isOwner = merchant.myRole === 'OWNER';
  const [team, docs] = isOwner
    ? await Promise.all([
        api.seller.team().catch(() => ({ members: [], invitations: [] })),
        api.seller.documents().catch(() => ({ documents: [] as SellerDocumentDto[] })),
      ])
    : [{ members: [], invitations: [] }, { documents: [] as SellerDocumentDto[] }];
  return (
    <>
      <PageHeader
        title="Titular y RUC"
        description="Cambia el RUC o el titular de un comercio aprobado. Es un trámite con revisión de la plataforma: nada cambia hasta que se aprueba."
        breadcrumb={[{ label: 'Configuración' }, { label: 'Titular y RUC' }]}
      />
      <MerchantChanges
        changes={changes}
        members={team.members}
        documents={docs.documents}
        isOwner={isOwner}
        needsPassword={me.hasPassword}
        merchantApproved={merchant.status === 'APPROVED'}
      />
    </>
  );
}
