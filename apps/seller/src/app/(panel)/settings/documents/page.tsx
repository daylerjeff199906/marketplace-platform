import type { Metadata } from 'next';
import { ApiError } from '@marketplace/api-client';
import { Alert, PageHeader } from '@marketplace/ui';
import { DocumentsManager } from '../../../../components/documents-manager';
import { serverApi } from '../../../../lib/api';

export const metadata: Metadata = { title: 'Documentos' };

export default async function DocumentsPage() {
  let data;
  try {
    data = await (await serverApi()).seller.documents();
  } catch (e) {
    if (e instanceof ApiError && e.status === 403) {
      return (
        <>
          <PageHeader title="Documentos" />
          <Alert tone="warn" title="Sin permiso">
            Solo el propietario y los gerentes gestionan los documentos del comercio.
          </Alert>
        </>
      );
    }
    throw e;
  }
  return (
    <>
      <PageHeader
        title="Documentos"
        description="Evidencia que la plataforma revisa para aprobar tu comercio (ficha RUC, DNI del representante…)."
        breadcrumb={[{ label: 'Configuración' }, { label: 'Documentos' }]}
      />
      <DocumentsManager data={data} />
    </>
  );
}
