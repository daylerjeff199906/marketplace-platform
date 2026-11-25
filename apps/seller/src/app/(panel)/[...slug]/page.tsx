import { notFound } from 'next/navigation';
import { Alert, PageHeader } from '@marketplace/ui';
import { PENDING_PHASES } from '../../../lib/nav';

/** Rutas del menú cuyo módulo pertenece a una fase posterior: se declaran, no se simulan con datos falsos. */
export default async function PendingPage({ params }: { params: Promise<{ slug: string[] }> }) {
  const { slug } = await params;
  const entry = PENDING_PHASES[slug.join('/')];
  if (!entry) notFound();
  return (
    <>
      <PageHeader title={entry.title} />
      <Alert tone="info" title={`Disponible en ${entry.phase}`}>
        {entry.description}
      </Alert>
    </>
  );
}
