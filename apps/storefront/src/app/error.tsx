'use client';

import { Button } from '@marketplace/ui';

export default function ErrorPage({ reset }: { error: Error; reset: () => void }) {
  return (
    <div className="mx-auto max-w-[560px] px-4 py-24 text-center">
      <h1 className="text-[32px] font-semibold">Algo salió mal</h1>
      <p className="mt-2 text-steel">
        No pudimos cargar esta página. Puedes reintentar sin perder tu información.
      </p>
      <Button className="mt-6" onClick={reset}>
        Reintentar
      </Button>
    </div>
  );
}
