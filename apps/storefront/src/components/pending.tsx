import Link from 'next/link';
import { Alert, buttonClasses } from '@marketplace/ui';

/** Ruta del mapa de docs/05_STOREFRONT.md cuyo módulo pertenece a una fase posterior. */
export function PendingModule({
  title,
  phase,
  description,
}: {
  title: string;
  phase: string;
  description: string;
}) {
  return (
    <div className="mx-auto max-w-[720px] px-4 py-16 sm:px-6">
      <h1 className="text-[32px] font-semibold leading-tight">{title}</h1>
      <Alert tone="info" title={`Disponible en ${phase}`} className="mt-6">
        {description}
      </Alert>
      <Link href="/" className={buttonClasses('secondary', 'md', 'mt-6')}>
        Volver al inicio
      </Link>
    </div>
  );
}
