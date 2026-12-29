'use client';

import { useRouter } from 'next/navigation';
import { useRef, useState } from 'react';
import { RETURN_EVIDENCE_LIMITS, type ReturnEvidenceDto } from '@marketplace/contracts';
import { ConfirmDialog } from './confirm-dialog';
import { Alert } from './feedback';
import { Button } from './primitives';

const SIDE_LABEL = { BUYER: 'Comprador', SELLER: 'Vendedor' } as const;
const size = (n: number) =>
  n > 1_048_576 ? `${(n / 1_048_576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`;

/**
 * Evidencia de una devolución: fotos en miniatura y PDF como enlace. Los archivos se piden a la API con la sesión del
 * usuario (`/api/v1/...`); no existe una URL pública. `base` es la ruta de la devolución en cada app.
 */
export function EvidenceGallery({
  evidence,
  base,
  onRemove,
}: {
  evidence: ReturnEvidenceDto[];
  /** Prefijo de la ruta de evidencia, p. ej. `/returns/<id>/evidence`. */
  base: string;
  /** Si se indica, cada archivo muestra «Retirar». */
  onRemove?: (id: string) => void | Promise<void>;
}) {
  if (evidence.length === 0) {
    return <p className="text-[13px] text-fog">Sin archivos adjuntos.</p>;
  }
  return (
    <ul className="flex flex-wrap gap-3">
      {evidence.map((e) => {
        const href = `/api/v1${base}/${e.id}/file`;
        return (
          <li key={e.id} className="w-[112px] text-[12px]">
            <a
              href={href}
              target="_blank"
              rel="noreferrer"
              className="block overflow-hidden rounded-input border border-cloud bg-paper"
              aria-label={`Abrir ${e.filename}`}
            >
              {e.mime.startsWith('image/') ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={href}
                  alt={e.filename}
                  className="h-[84px] w-full object-cover"
                  loading="lazy"
                />
              ) : (
                <span className="flex h-[84px] items-center justify-center text-[13px] font-medium text-steel">
                  PDF
                </span>
              )}
            </a>
            <p className="mt-1 truncate" title={e.filename}>
              {e.filename}
            </p>
            <p className="text-fog">
              {SIDE_LABEL[e.side]} · {size(e.sizeBytes)}
            </p>
            {onRemove ? (
              <button
                type="button"
                className="text-err-fg underline underline-offset-2"
                onClick={() => void onRemove(e.id)}
              >
                Retirar
              </button>
            ) : null}
          </li>
        );
      })}
    </ul>
  );
}

/** Sube uno o varios archivos (JPEG, PNG o PDF, 5 MB c/u) a `path` y refresca la página. */
export function EvidenceUploader({
  path,
  app,
  remaining = RETURN_EVIDENCE_LIMITS.maxPerSide,
}: {
  path: string;
  app: 'storefront' | 'seller';
  remaining?: number;
}) {
  const router = useRouter();
  const ref = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function send(files: File[]) {
    setPending(true);
    setError(null);
    const failures: string[] = [];
    for (const file of files.slice(0, Math.max(0, remaining))) {
      if (file.size > RETURN_EVIDENCE_LIMITS.maxBytes) {
        failures.push(`${file.name}: supera los 5 MB`);
        continue;
      }
      const form = new FormData();
      form.set('file', file);
      try {
        const res = await fetch(`/api/v1${path}`, {
          method: 'POST',
          body: form,
          credentials: 'include',
          headers: { 'x-client-app': app },
        });
        if (!res.ok) {
          const body = (await res.json().catch(() => null)) as {
            error?: { message?: string };
          } | null;
          failures.push(`${file.name}: ${body?.error?.message ?? 'no se pudo subir'}`);
        }
      } catch {
        failures.push(`${file.name}: sin conexión`);
      }
    }
    if (files.length > remaining) failures.push(`Solo caben ${remaining} archivo(s) más.`);
    setError(failures.length ? failures.join(' · ') : null);
    setPending(false);
    if (ref.current) ref.current.value = '';
    router.refresh();
  }

  if (remaining <= 0) {
    return <p className="text-[13px] text-fog">Alcanzaste el máximo de archivos.</p>;
  }
  return (
    <div className="space-y-2">
      {error ? <Alert tone="err">{error}</Alert> : null}
      <input
        ref={ref}
        type="file"
        multiple
        accept="image/jpeg,image/png,application/pdf"
        className="sr-only"
        id={`ev-${path}`}
        onChange={(e) => void send(Array.from(e.target.files ?? []))}
      />
      <Button variant="secondary" loading={pending} onClick={() => ref.current?.click()}>
        Adjuntar fotos o PDF
      </Button>
      <p className="text-[12px] text-fog">
        JPEG, PNG o PDF · hasta 5 MB cada uno · máximo {RETURN_EVIDENCE_LIMITS.maxPerSide} por
        parte.
      </p>
    </div>
  );
}

/** Evidencia del comprador con «Retirar» (solo mientras la solicitud no tiene respuesta). */
export function RemovableEvidence({
  evidence,
  base,
  app,
}: {
  evidence: ReturnEvidenceDto[];
  base: string;
  app: 'storefront' | 'seller';
}) {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [removing, setRemoving] = useState<string | null>(null);
  const [pending, setPending] = useState(false);
  async function remove(id: string) {
    setError(null);
    const res = await fetch(`/api/v1${base}/${id}`, {
      method: 'DELETE',
      credentials: 'include',
      headers: { 'x-client-app': app },
    });
    if (!res.ok) {
      const body = (await res.json().catch(() => null)) as { error?: { message?: string } } | null;
      setError(body?.error?.message ?? 'No se pudo retirar el archivo.');
    }
    router.refresh();
  }
  return (
    <div className="space-y-2">
      {error ? <Alert tone="err">{error}</Alert> : null}
      <EvidenceGallery evidence={evidence} base={base} onRemove={setRemoving} />
      <ConfirmDialog
        open={removing !== null}
        onClose={() => setRemoving(null)}
        onConfirm={() => {
          if (!removing) return;
          setPending(true);
          void remove(removing).finally(() => {
            setPending(false);
            setRemoving(null);
          });
        }}
        title="¿Retirar este archivo?"
        description="Dejará de formar parte de la solicitud."
        confirmLabel="Sí, retirar"
        pending={pending}
      />
    </div>
  );
}
