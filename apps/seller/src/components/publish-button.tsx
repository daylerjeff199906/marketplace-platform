'use client';

import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Rocket } from 'lucide-react';
import { createApiClient } from '@marketplace/api-client';
import { Button } from '@marketplace/ui';
import { toApiError } from '../lib/client';
import { publish, type PublishTarget } from '../lib/publish';

/** «Publicar» desde una fila de la lista: publica la ficha si hace falta y luego sus ofertas. */
export function PublishButton({
  target,
  productName,
  directPublish,
}: {
  target: PublishTarget;
  productName: string;
  directPublish: boolean;
}) {
  const router = useRouter();
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const label = directPublish ? 'Publicar' : 'Enviar a moderación';

  async function run() {
    setPending(true);
    setError(null);
    try {
      await publish(createApiClient({ app: 'seller' }), target);
    } catch (e) {
      setError(toApiError(e).message);
    } finally {
      // También tras un error: la ficha pudo quedar publicada antes de fallar la oferta.
      router.refresh();
      setPending(false);
    }
  }

  return (
    <span className="flex flex-col items-start gap-1">
      <Button
        size="sm"
        loading={pending}
        onClick={() => void run()}
        aria-label={`${label}: ${productName}`}
        title={label}
      >
        {/* Mientras carga, el propio botón muestra su indicador. */}
        {pending ? null : <Rocket className="size-4" aria-hidden="true" />}
      </Button>
      {error ? (
        <span role="alert" className="max-w-56 text-[13px] text-err-fg">
          {error}
        </span>
      ) : null}
    </span>
  );
}
