import { notFound } from 'next/navigation';
import { Alert, PageHeader } from '@marketplace/ui';
import { PENDING_PHASES } from '../../../lib/nav';

/** Rutas del backoffice cuyo módulo pertenece a una fase posterior (docs/06_ADMIN_PANEL.md): declaradas, no simuladas. */
export default async function PendingPage({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params;
  const entry = PENDING_PHASES[slug.join('/')];
  if (!entry) notFound();
  return (
    <>
      <PageHeader title={entry.title} />
      <Alert tone="info" title={`Disponible en ${entry.phase}`}>
        Este módulo todavía no está implementado. No se muestran datos de ejemplo para evitar
        confundir cifras reales con simuladas.
      </Alert>
    </>
  );
}
